"use client";

import { requestLogoutConfirmation } from "@/components/layout/LogoutConfirmDialog";
import Link from "next/link";
import {useEffect,useRef} from "react";
import { ArrowRight, Loader2, Lock } from "lucide-react";
import { useAppStore } from "@/lib/store/AppStore";
import { professionalOwnsStore } from "@/lib/data/professional";
import { useAuth, useCatalog, useMarketplace, useUi } from "@/lib/store/domains/contexts";
import { useActiveSection } from "@/lib/store/useActiveSection";
import { CurrencySelector } from "@/components/ui/CurrencySelector";
import { MemberSettings } from "@/components/MemberDashboard";
import { MemberOverview } from "@/components/member/MemberOverview";
import { ProviderProfileManager } from "@/components/ProviderProfileManager";
import { MemberArt } from "@/components/member/MemberArt";
import styles from "@/components/member/MemberExperience.module.css";
import { canManageFreelance } from "@/lib/data/freelanceWorkspace";
import type { UserProfile } from "@/lib/types";

const normalized = (value?: string) => (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function MemberPage({ view = "overview", editProfile = false, verifyOnArrival=false }: { view?: "overview" | "settings"; editProfile?: boolean; verifyOnArrival?:boolean }) {
  const { setKycModalOpen, setVendorApplicationModalOpen } = useUi();
  const { isUserLoggedIn, userProfile, sessionChecking, kycSubmissions, myKycSubmissions, myOrders, isAdmin, loginUser } = useAuth();
  const { stores, marketplaceProducts, freelances, enterprises, vendorApplications } = useMarketplace();
  const { trainingCenters } = useCatalog();
  const { platformLoaded, refreshPlatformData } = useAppStore();
  const { setActiveTab } = useActiveSection();

  const verificationOpened=useRef(false);
  useEffect(()=>{
    if(!verifyOnArrival||sessionChecking||!isUserLoggedIn||!userProfile||!platformLoaded||verificationOpened.current)return;
    verificationOpened.current=true;
    if(userProfile.kycStatus!=="approuve")setKycModalOpen(true);
    const url=new URL(window.location.href);
    url.searchParams.delete("verify");
    window.history.replaceState(window.history.state,"",url.pathname+url.search+url.hash);
  },[verifyOnArrival,sessionChecking,isUserLoggedIn,userProfile,platformLoaded,setKycModalOpen]);

  if (sessionChecking || (isUserLoggedIn && (!userProfile || (view === "overview" && !platformLoaded)))) {
    return <div className={styles.scope}><div className={styles.wrap}><p className={styles.surface + " " + styles.feedback} role="status">
      <Loader2 className={styles.icon + " motion-safe:animate-spin"} /> Chargement de votre espace membre…
    </p></div></div>;
  }
  if (!isUserLoggedIn || !userProfile) {
    return <div className={styles.scope}><div className={styles.wrap}>
      <header className={styles.hero}><div><span className={styles.eyebrow}>Fortia Hub</span><h1>Mon compte</h1><p>Retrouvez votre profil, vos achats et vos préférences.</p></div><MemberArt motif="account" className={styles.heroArt} /></header>
      {view === "overview" && <section className={styles.surface}><CurrencySelector className="block p-4" /></section>}
      <section className={styles.surface + " " + styles.empty}>
        <MemberArt motif="account" /><h3>Accéder à mon espace personnel</h3>
        <p className={styles.muted}>Connectez-vous pour retrouver votre bibliothèque, vos messages et vos paramètres.</p>
        <div className={styles.actions}><Link href="/login" className={styles.cta}><Lock className={styles.icon} />Se connecter</Link>
          <Link href="/register" className={styles.secondary}>Créer un compte<ArrowRight className={styles.icon} /></Link></div>
      </section>
    </div></div>;
  }

  const id = userProfile.id;
  const email = userProfile.email?.toLowerCase();
  const matchesProvider = (profile: { id: string }) => !!id && ((profile as { userId?: string }).userId === id || profile.id === id);
  const freelance = (freelances ?? []).find(matchesProvider) || null;
  const enterprise = (enterprises ?? []).find(matchesProvider) || null;
  const ownKyc = (myKycSubmissions?.length ? myKycSubmissions : kycSubmissions ?? []).filter(
    request => request.applicantId && id ? request.applicantId === id : !!email && request.email?.toLowerCase() === email
  );
  const submissionState = normalized(ownKyc[0]?.status);
  const verifiedIdentity = userProfile.kycStatus === "approuve" || ownKyc.some(request => normalized(request.status).startsWith("approuv"));
  const approved = verifiedIdentity || userProfile.badge === "green" || userProfile.badge === "gold" || !!freelance || !!enterprise;
  const status: UserProfile["kycStatus"] = verifiedIdentity ? "approuve"
    : submissionState.startsWith("en attente") || submissionState.startsWith("en_attente") ? "en_attente"
    : submissionState.startsWith("rejet") ? "rejete" : userProfile.kycStatus;
  const ownedStores = id ? (stores ?? []).filter(store=>professionalOwnsStore(store,{id,email})) : [];
  const activeStore = ownedStores.find(store => store.status === "active");
  const memberStore = activeStore ?? ownedStores.find(store => store.status === "pending") ?? ownedStores.find(store => store.status === "suspended");
  const openKyc = () => setKycModalOpen(true);
  const vendorPending=(vendorApplications??[]).some(a=>(a.userId?a.userId===id:!!email&&a.email?.toLowerCase()===email)&&normalized(a.status).startsWith("en attente"));
  if (view === "settings") return <MemberSettings
    user={userProfile} kycStatus={status} editProfile={editProfile} orders={myOrders}
    onOpenKyc={openKyc} onLogout={requestLogoutConfirmation} onUpdateProfile={updates => loginUser(updates as UserProfile)}
  />;

  const ownedCenters = id ? (trainingCenters ?? []).filter(center => center.ownerId === id) : [];
  const center = ownedCenters.find(item => item.status === "active") ??
    [...ownedCenters].sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")))[0];

  return <MemberOverview
    user={userProfile} kycStatus={status} badgeType={freelance?.badge || (enterprise ? "gold" : userProfile.badge)}
    orders={myOrders} products={marketplaceProducts ?? []} stores={stores ?? []} ownedStore={memberStore}
    instructorStatus={center?.status} providerEligible={approved} isAdmin={isAdmin}
    providerHasProfile={!!freelance || !!enterprise} vendorPending={vendorPending}
    freelanceEligible={canManageFreelance({ ...userProfile, isActive: true, badge: userProfile.badge ?? "", kycStatus: userProfile.kycStatus ?? "" }, !!freelance)}
    providerTypeLabel={freelance || userProfile.accountType === "freelance" ? "freelance" : enterprise ? "entreprise" : undefined}
    providerProfileManager={approved && !freelance && enterprise && userProfile.accountType !== "freelance" ? <ProviderProfileManager user={userProfile} enterprise={enterprise} onSaved={refreshPlatformData} /> : null}
    openKyc={openKyc} openVendor={() => vendorPending ? setActiveTab("marketplace") : userProfile.kycStatus==="approuve"?setVendorApplicationModalOpen(true):openKyc()} openInstructor={() => setActiveTab("instructor")}
  />;
}
