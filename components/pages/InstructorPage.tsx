"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, LayoutDashboard, Loader2, MessageSquare, Star } from "lucide-react";
import w from "@/components/InstructorWorkspace.module.css";
import { useRouter } from "next/navigation";
import {
  createCheckout,
  fetchPaymentProviders,
  pickPreferredProvider,
  type CheckoutItem,
} from "@/lib/services/paymentsClient";
import { useAppStore } from "@/lib/store/AppStore";
import { clearCache } from "@/lib/services/api/http";
import { useAuth, useCatalog, useUi } from "@/lib/store/domains/contexts";
import { InstructorDashboard } from "@/components/InstructorDashboard";
import { ReviewsManagerPanel } from "@/components/reviews/ReviewsManagerPanel";
import { fetchUnreadSummary } from "@/lib/services/messagingClient";
import type { TrainingCenter } from "@/lib/types";

export function InstructorPage({section,embedded=false}:{section?:"lectures"|"drafts"|"students"|"storage"|"settings";embedded?:boolean}={}) {
  const router = useRouter();
  const { isUserLoggedIn, userProfile, sessionChecking } = useAuth();
  const {setKycModalOpen}=useUi();
  const [spaceTab, setSpaceTab] = React.useState<"dashboard" | "reviews">("dashboard");

  // Messages reçus en tant que formateur (badge numéroté sur l'onglet).
  const [chatUnread, setChatUnread] = React.useState(0);
  React.useEffect(() => {
    if (!isUserLoggedIn || embedded) return;
    let mounted = true;
    const load = async () => {
      const summary = await fetchUnreadSummary();
      if (mounted) setChatUnread(summary.asInstructor);
    };
    load();
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") load();
    }, 20000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [isUserLoggedIn, embedded]);
  const { courses, trainingCenters, instructorStoragePurchases, instructorCenter, createTrainingCenter, addInstructorCourse, updateInstructorCourse, suspendInstructorCourse, deleteInstructorCourse, loadAllCourses } = useCatalog();
  const { platformLoaded, refreshPlatformData } = useAppStore();

  // Centre de formation : le catalogue public ne contient que la première page et
  // exclut les brouillons. On charge donc l'intégralité des formations
  // (brouillons inclus) dès que la session est connue.
  React.useEffect(() => {
    if (isUserLoggedIn) {
      // Lecture FORCÉE (sans cache) : les centres mis en cache 5 min réaffichaient
      // l'ancienne photo / le nom précédent après un rechargement.
      clearCache(["marketplace", "catalog"]);
      // Avoid competing catalogue writes: the full owner course list must be loaded last.
      void refreshPlatformData(true).then(() => {
        if (!embedded || section === "lectures" || section === "students" || section === "storage") return loadAllCourses();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isUserLoggedIn]);

  // Anti-flash au rechargement : on n'affiche JAMAIS « créer votre centre » ou
  // « connectez-vous » tant que la session et les données ne sont pas chargées.

  if (!platformLoaded || sessionChecking) {
    return <section className={w.scope}><div className={w.wrap}><div className={w.panel}>
      <p className={w.muted} role="status"><Loader2 className={w.icon + " inline motion-safe:animate-spin"} /> Chargement du centre…</p>
    </div></div></section>;
  }
  // Centre du formateur connecté — UN SEUL par compte, choisi de façon
  // déterministe (actif/payé d'abord, puis le plus récent). On ignore un
  // `instructorCenter` qui appartiendrait à un autre compte (données résiduelles
  // d'une session précédente : c'est ce qui affichait tour à tour IBX, IBXPRESS…).
  const ownedCenters = userProfile?.id
    ? trainingCenters.filter((c) => c.ownerId === userProfile.id)
    : [];
  const rank = (c: TrainingCenter) => (c.feePaid || c.status === "active" ? 1 : 0);
  const myCenter =
    ownedCenters.sort((a, b) => {
      const diff = rank(b) - rank(a);
      if (diff !== 0) return diff;
      return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    })[0] ||
    (userProfile?.id && instructorCenter?.ownerId === userProfile.id ? instructorCenter : null);

  // Accès BANNI par l'administration : le formateur ne peut plus entrer.

  if(isUserLoggedIn&&!myCenter&&userProfile.kycStatus!=="approuve")return <section className={w.scope}><div className={w.wrap}><section className={w.panel}><h2>Vérification professionnelle requise</h2><p>Votre identité est vérifiée une seule fois pour les trois activités.</p><button type="button" className={w.secondary} onClick={()=>setKycModalOpen(true)}>Vérifier mon identité</button></section></div></section>;
  if (isUserLoggedIn && myCenter?.status === "banned") {
    return <section className={w.scope}><div className={w.wrap}>
      <Link href="/member" className={w.crumb}><ArrowLeft className={w.icon} />Mon compte</Link>
      <header className={w.studioHero}><span className={w.eyebrow}>Fortia Hub · Centre de formation</span><h1>Accès suspendu</h1>
        <p>L’administration a suspendu cet espace. Vous ne pouvez pas gérer ni publier de formations depuis ce centre.</p></header>
      <div className={w.panel + " " + w.empty}>
        <p className={w.muted}>Contactez l’assistance pour connaître les possibilités de réexamen.</p>
        <a className={w.secondary} href="mailto:support@fortiahub.com?subject=Suspension%20de%20mon%20espace%20formateur">Contacter le support</a>
      </div>
    </div></section>;
  }
  // Achat d'espace de stockage : mémorisé ici, l'étape PAIEMENT (page, sans
  // fenêtre superposée) prend alors la place du tableau de bord.
  const startPayment = async (items: CheckoutItem[], successMessage: string) => {
    try {
      const { available } = await fetchPaymentProviders();
      const provider = pickPreferredProvider(available);
      if (!provider) {
        alert("Aucun moyen de paiement n'est configuré. Contactez l'administration.");
        return;
      }
      const result = await createCheckout({ provider, items });
      if (!result.success) {
        alert(result.error || "Le paiement n'a pas pu être initialisé.");
        return;
      }
      if (result.status === "paid") {
        alert(successMessage);
        refreshPlatformData(true);
        return;
      }
      if (result.requiresRedirect && result.checkoutUrl) {
        window.location.href = String(result.checkoutUrl);
        return;
      }
      window.location.href = `/payments/return?order_id=${result.orderId}`;
    } catch {
      alert("Erreur réseau : le paiement n'a pas été initialisé.");
    }
  };

  const handleBuyStorage = async (center: TrainingCenter, gb: number) => {
    const planCode=Number.isInteger(gb)&&gb>0?"storage_"+gb+"gb":"";
    if (!planCode) {
      alert("Cette offre de stockage n'existe pas.");
      return;
    }
    await startPayment(
      [{ type: "storage", planCode, centerId: center.id }],
      "Stockage activé."
    );
  };

  const handlePayCenterFee = async (center: TrainingCenter) => {
    await startPayment(
      [{ type: "feature", planCode: "center_fee", centerId: center.id }],
      "Frais d'ouverture réglés : votre centre est activé."
    );
  };


  return (
    <section className={`${w.scope} ${embedded ? w.embedded : ""}`}>
      <div className={w.wrap}>
        {!embedded && <div className={w.headerRow}>
          <Link href="/member" className={w.crumb}><ArrowLeft className={w.icon} />Mon compte</Link>
          {!isUserLoggedIn && <span className={w.eyebrow}>Fortia Hub</span>}
        </div>}
        {!embedded && isUserLoggedIn && <nav className={w.nav} aria-label="Navigation professionnelle">
          <button type="button" aria-pressed={spaceTab === "dashboard"} onClick={() => setSpaceTab("dashboard")}><LayoutDashboard className={w.icon} />Studio</button>
          <button type="button" aria-pressed={spaceTab === "reviews"} onClick={() => setSpaceTab("reviews")}><Star className={w.icon} />Avis</button>
          <Link href="/messages"><MessageSquare className={w.icon} />Messages{chatUnread > 0 && <small>{chatUnread > 99 ? "99+" : chatUnread}</small>}</Link>
        </nav>}
        {embedded || spaceTab === "dashboard" || !isUserLoggedIn ? (
          <InstructorDashboard
            section={section} embedded={embedded}
            center={myCenter}
            userId={userProfile?.id}
            courses={courses}
            storagePurchases={instructorStoragePurchases}
            isUserLoggedIn={isUserLoggedIn}
            userEmail={userProfile?.email}
            onCreateCenter={(data) => createTrainingCenter(data)}
            onAddCourse={addInstructorCourse}
            onUpdateCourse={updateInstructorCourse}
            onSuspendCourse={suspendInstructorCourse}
            onDeleteCourse={deleteInstructorCourse}
            onBuyStorage={handleBuyStorage}
            onPayCenterFee={handlePayCenterFee}
            onOpenAuthModal={() => router.push("/login")}
          />
        ) : (
          <div className={w.structured}>
            <header className={w.studioHero}><span className={w.eyebrow}>Centre de formation</span><h1>Avis des apprenants</h1><p>Consultez et gérez les avis liés à vos formations.</p></header>
            <ReviewsManagerPanel type="course" />
          </div>
        )}
      </div>
    </section>
  );
}
