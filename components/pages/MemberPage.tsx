"use client";

import Link from "next/link";
import { ArrowRight, Loader2, Lock } from "lucide-react";
import { useAppStore } from "@/lib/store/AppStore";
import { useAuth, useCatalog, useMarketplace, useUi } from "@/lib/store/domains/contexts";
import { useActiveSection } from "@/lib/store/useActiveSection";
import { MemberDashboard } from "@/components/MemberDashboard";
import { ProviderProfileManager } from "@/components/ProviderProfileManager";
import { MemberArt } from "@/components/member/MemberArt";
import styles from "@/components/member/MemberExperience.module.css";
import type { UserProfile } from "@/lib/types";

const normalized = (value?: string) => (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function MemberPage({ initialTab }: { initialTab?: "settings" | "payments" }) {
  const { setKycModalOpen } = useUi();
  const { isUserLoggedIn, userProfile, sessionChecking, kycSubmissions, myKycSubmissions, myOrders, isAdmin, logoutUser, loginUser } = useAuth();
  const { stores, freelances, enterprises } = useMarketplace();
  const { trainingCenters } = useCatalog();
  const { platformLoaded, refreshPlatformData } = useAppStore();
  const { setActiveTab } = useActiveSection();

  if (sessionChecking || (isUserLoggedIn && (!userProfile || !platformLoaded))) {
    return <div className={styles.scope}><div className={styles.wrap}><p className={styles.surface + " " + styles.feedback} role="status">
      <Loader2 className={styles.icon + " motion-safe:animate-spin"} /> Chargement de votre espace membre…
    </p></div></div>;
  }
  if (!isUserLoggedIn || !userProfile) {
    return <div className={styles.scope}><div className={styles.wrap}>
      <header className={styles.hero}><div><span className={styles.eyebrow}>Fortia Hub</span><h1>Mon compte</h1><p>Retrouvez votre profil, vos achats et vos préférences.</p></div><MemberArt motif="account" className={styles.heroArt} /></header>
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
  const ownedStores = email ? (stores ?? []).filter(store => store.ownerEmail?.toLowerCase() === email) : [];
  const activeStore = ownedStores.find(store => store.status === "active");
  const ownedCenters = id ? (trainingCenters ?? []).filter(center => center.ownerId === id) : [];
  const center = ownedCenters.find(item => item.status === "active") ??
    [...ownedCenters].sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")))[0];

  return <MemberDashboard
    user={userProfile}
    onOpenVendor={() => setActiveTab("vendor")}
    onOpenInstructor={() => setActiveTab("instructor")}
    providerProfileManager={approved ? <ProviderProfileManager user={userProfile} freelance={freelance} enterprise={enterprise} onSaved={refreshPlatformData} /> : null}
    isProviderApproved={approved}
    hasProviderProfile={!!(freelance || enterprise)}
    providerTypeLabel={freelance ? "Freelance" : enterprise ? "Entreprise" : "Freelance"}
    hasApprovedStore={!!activeStore}
    hasPendingStore={ownedStores.some(store => store.status === "pending")}
    hasSuspendedStore={!activeStore && ownedStores.some(store => store.status === "suspended")}
    vendorSales={activeStore?.salesCount}
    instructorStatus={center?.status}
    kycStatus={status}
    onOpenKyc={() => setKycModalOpen(true)}
    badgeType={freelance?.badge || (enterprise ? "gold" : userProfile.badge)}
    isAdmin={isAdmin}
    orders={myOrders as Parameters<typeof MemberDashboard>[0]["orders"]}
    onLogout={logoutUser}
    onUpdateProfile={updates => loginUser(updates as UserProfile)}
    initialTab={initialTab || "settings"}
  />;
}
