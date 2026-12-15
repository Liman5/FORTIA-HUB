"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useAppStore } from "@/lib/store/AppStore";
import { useAuth, useCatalog, useMarketplace, useUi } from "@/lib/store/domains/contexts";
import { useActiveSection } from "@/lib/store/useActiveSection";
import { MemberDashboard } from "@/components/MemberDashboard";
import { ProviderProfileManager } from "@/components/ProviderProfileManager";
import { Lock, Building2, ShieldCheck, ArrowRight } from "lucide-react";

export function MemberPage({ initialTab }: { initialTab?: "settings" | "payments" }) {
  const { isKycModalOpen, setKycModalOpen, setSelectedCourseForPlayer } = useUi();
  const { isUserLoggedIn, userProfile, sessionChecking, kycSubmissions, myKycSubmissions, myOrders, isAdmin, logoutUser, loginUser } = useAuth();
  const { marketplaceProducts, stores, marketplaceOrders, freelances, enterprises } = useMarketplace();
  const { courses, trainingCenters, ensureCoursesByIds } = useCatalog();
  const { refreshPlatformData } = useAppStore();
  const { setActiveTab } = useActiveSection();
  const router = useRouter();

  // Les formations suivies par le membre peuvent se trouver au-delà de la
  // première page du catalogue : on complète la liste par identifiant.
  React.useEffect(() => {
    const ids = (userProfile?.enrolledCourseIds || []) as string[];
    if (ids.length > 0) ensureCoursesByIds(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userProfile?.id, (userProfile?.enrolledCourseIds || []).length]);

  // Profil Freelance / Entreprise du membre connecté (après approbation KYC)
  // userId est renvoyé par la base même si absent du type TS → cast via any
  const myFreelance = (freelances || []).find((f) => (f as any).userId === userProfile?.id || f.id === userProfile?.id);
  const myEnterprise = (enterprises || []).find((e) => (e as any).userId === userProfile?.id || e.id === userProfile?.id);
  // Source de vérité : la base (profil freelance/entreprise OU statut KYC/badge renvoyé par le serveur)
  const serverKycApproved =
    userProfile?.kycStatus === "approuve" ||
    userProfile?.badge === "green" ||
    userProfile?.badge === "gold";
  const isProviderApproved = serverKycApproved || !!myFreelance || !!myEnterprise;

  // Dernière demande KYC de l'utilisateur connecté (source serveur /api/me d'abord)
  const kycSource = myKycSubmissions && myKycSubmissions.length > 0 ? myKycSubmissions : kycSubmissions || [];
  const myKycList = kycSource.filter(
    (k) =>
      (k.applicantId && userProfile?.id && k.applicantId === userProfile.id) ||
      (userProfile?.email && k.email && k.email.toLowerCase() === userProfile.email.toLowerCase())
  );
  // Un dossier déjà approuvé prime sur une demande plus récente en attente.
  const myKyc =
    myKycList.find((k) =>
      String(k.status || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .startsWith("approuv")
    ) || myKycList[0];
  const kycStatus = String(myKyc?.status || "");
  const kycPending = !!myKyc && (kycStatus === "En attente" || kycStatus === "En_attente");
  const kycApproved = isProviderApproved || (!!myKyc && (kycStatus === "Approuvé" || kycStatus === "Approuve"));
  const kycRejected = !!myKyc && (kycStatus === "Rejeté" || kycStatus === "Rejete");

  // Boutique du vendeur connecté (par email) — l'accès au dashboard vendeur n'est
  // accordé que si la boutique est réellement approuvée (statut "active").
  const ownedStores = userProfile?.email
    ? stores.filter(
        (s) =>
          (s.ownerEmail === userProfile.email || s.ownerEmail?.toLowerCase() === userProfile.email?.toLowerCase())
      )
    : [];
  const myApprovedStore = ownedStores.find((s) => s.status === "active") || null;
  const myPendingStore = ownedStores.find((s) => s.status === "pending") || null;

  // Centre de formation du membre connecté
  const hasTrainingCenter = (trainingCenters || []).some((c) => c.ownerId === userProfile?.id);

  // Pendant la vérification de session, on n'affiche JAMAIS « reconnectez-vous »
  if (sessionChecking) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center gap-4 text-white">
        <div className="w-14 h-14 rounded-2xl bg-[#D69E25]/20 border border-[#D69E25]/40 flex items-center justify-center">
          <span className="block w-6 h-6 border-2 border-[#D69E25] border-t-transparent rounded-full animate-spin" style={{ animationDuration: "1s" }} />
        </div>
        <p className="text-xs font-bold text-slate-400 animate-pulse">Chargement de votre session…</p>
      </div>
    );
  }

  if (!isUserLoggedIn) {
    return (
      <div className="py-16 px-4 max-w-2xl mx-auto text-center space-y-6">
        <div className="p-8 sm:p-10 bg-[#011D46]/90 border-2 border-[#D69E25]/40 rounded-3xl space-y-5 shadow-2xl relative overflow-hidden">
          <div className="w-16 h-16 rounded-2xl bg-[#D69E25]/20 border border-[#D69E25]/40 text-[#D69E25] flex items-center justify-center mx-auto shadow-inner">
            <Lock className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-black text-white">Mon Compte FORTIA HUB</h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed font-medium max-w-lg mx-auto">
              Veuillez vous connecter pour accéder à votre tableau de bord, vos formations
              achetées, vos attestations et paramètres.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-2 justify-center">
            <button
              onClick={() => router.push("/login")}
              className="px-6 py-3 bg-[#D69E25] text-[#021231] font-black rounded-xl text-xs shadow-lg hover:bg-amber-400 transition cursor-pointer"
            >
              Se Connecter à Mon Compte
            </button>
            <button
              onClick={() => router.push("/register")}
              className="px-6 py-3 border-2 border-[#D69E25] text-[#D69E25] font-black rounded-xl text-xs hover:bg-[#D69E25]/10 transition cursor-pointer"
            >
              Créer un Compte Gratuit
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Bannière bouton accès boutique approuvée */}
            {/* Banniere suivi KYC */}
      {(kycPending || kycRejected) && !kycApproved && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
          <div className="rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3 border bg-amber-500/10 border-amber-500/40">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-black text-white">
                  {kycRejected ? "Votre demande KYC a ete rejetee" : "Votre demande KYC est en cours de traitement"}
                </p>
                <p className="text-[11px] text-slate-300">
                  {kycRejected
                    ? "Veuillez soumettre un nouveau dossier corrige pour obtenir votre badge certifie."
                    : "Notre equipe verifie votre dossier. Vous serez notifie des son approbation."}
                </p>
              </div>
            </div>
            <button
              onClick={() => setKycModalOpen(true)}
              className="px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-[#021231] font-black text-xs rounded-xl transition shadow-lg flex items-center gap-2"
            >
              <Building2 className="w-4 h-4" />
              <span>{kycRejected ? "Resoumettre un Dossier KYC" : "Suivre ma Demande KYC"}</span>
            </button>
          </div>
        </div>
      )}

      {/* Accès administrateur : affiché UNIQUEMENT pour un compte admin
          (rôle d'administration OU email présent dans les comptes admin). */}
      {isUserLoggedIn && isAdmin && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-[#D69E25]/45 bg-[#011D46]/80 px-4 py-3">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-[#D69E25]/15 border border-[#D69E25]/40 text-[#D69E25] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-black text-white">Accès administrateur</p>
                <p className="text-[11px] text-slate-300">
                  Votre compte dispose des droits d&apos;administration FORTIA HUB.
                </p>
              </div>
            </div>
            <button
              onClick={() => router.push("/admin")}
              className="shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-[#D69E25] px-4 py-2.5 text-[11px] font-black uppercase tracking-wide text-[#021231] hover:bg-[#E8B44A] transition"
            >
              <ShieldCheck className="w-4 h-4" />
              Ouvrir l&apos;administration
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <MemberDashboard
        user={userProfile}
        onOpenVendor={() => setActiveTab("vendor")}
        onOpenInstructor={() => setActiveTab("instructor")}
        providerProfileManager={isProviderApproved || kycApproved ? (
          <ProviderProfileManager
            user={userProfile}
            freelance={myFreelance || null}
            enterprise={myEnterprise || null}
            onSaved={refreshPlatformData}
          />
        ) : null}
        isProviderApproved={isProviderApproved || kycApproved}
        providerTypeLabel={myFreelance ? "Freelance" : myEnterprise ? "Entreprise" : "Freelance"}
        hasApprovedStore={!!myApprovedStore}
        hasPendingStore={!!myPendingStore}
        onOpenKyc={() => setKycModalOpen(true)}
        badgeType={myFreelance?.badge || myEnterprise ? "gold" : (myFreelance as any)?.badge || undefined}
        courses={courses}
        digitalProducts={marketplaceProducts as any}
        orders={myOrders as any}
        marketplaceProducts={marketplaceProducts as any}
        onOpenCourse={(course) => setSelectedCourseForPlayer((course as any) || null)}
        onLogout={logoutUser}
        onUpdateProfile={(updates) => loginUser(updates as any)}
        initialTab={initialTab || "settings"}
      />
    </>
  );
}