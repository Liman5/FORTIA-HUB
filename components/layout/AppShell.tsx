"use client";

import React from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAppStore } from "@/lib/store/AppStore";
import { useAuth } from "@/lib/store/domains/contexts";
import { useActiveSection } from "@/lib/store/useActiveSection";
import { Navbar } from "@/components/Navbar";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { BottomNavbar } from "@/components/BottomNavbar";
import { PWAInstallBanner } from "@/components/PWAInstallBanner";
import { AppUpdateWatcher } from "@/components/AppUpdateWatcher";
import { AdminAuthModal } from "@/components/AdminAuthModal";
import { KycModal } from "@/components/KycModal";
import { VendorApplicationModal } from "@/components/VendorApplicationModal";
import { Sidebar } from "@/components/layout/Sidebar";
import navStyles from "./FortiaNavigation.module.css";
import { SearchResultsModal } from "@/components/SearchResultsModal";
import { AnimatePresence } from "motion/react";
import { Bell } from "lucide-react";
import { registerServiceWorker } from "@/app/registerServiceWorker";
import { initPwaStore } from "@/lib/pwa/pwaStore";
import {
  showSystemNotification,
  getNotificationPermission,
  requestNotificationPermission,
  getNotifSettings,
} from "@/lib/services/appNotifications";
import { pingPresence } from "@/lib/services/messagingClient";
import { connectPushDevice } from "@/lib/services/pushDevice";
import { nativePermissionEvent } from "@/lib/services/nativePush";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAdminPage = pathname === "/admin";
  // `/` et `/landing` : la landing marketing historique (sans navbar ni barre du bas)
  const isLandingPage = pathname === "/landing";
  // `/messages` : messagerie pédagogique = page IMMERSIVE plein écran
  // (pas d'en-tête, pas de barre du bas, pas de marge basse : le composeur
  //  reste collé au bas de l'écran et rien ne recouvre la conversation).
  const isMessagesPage = pathname === "/messages";
  const isCourseReader = /^\/course\/[^/]+\/learn\/?$/.test(pathname);
  const isImmersivePage = isAdminPage || isLandingPage || isMessagesPage || isCourseReader;
  // Pages où la barre de recherche de l'en-tête est MASQUÉE : parcours dédiés
  // (espace membre, prestations, espace vendeur, espace formateur).
  const hideHeaderSearch =
    pathname === "/member" ||
    pathname === "/services" ||
    pathname.startsWith("/professional") ||
    pathname === "/vendor" ||
    pathname === "/instructor" ||
    pathname === "/cart" ||
    pathname === "/library" ||
    pathname === "/blog" ||
    pathname.startsWith("/service") ||
    pathname.startsWith("/vendorstore");
  const store = useAppStore();
  const { readInboxVersion, applyInboxSnapshot } = useAuth();
  const { activeTab, setActiveTab } = useActiveSection();

  const {
    siteContent,
    cartItems,
    isAdmin,
    setAdmin,
    isUserLoggedIn,
    userProfile,
    sessionChecking,
    logoutUser,
    notifications,
    myNotifications,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    deleteNotification,
    clearNotifications,
    isKycModalOpen,
    setKycModalOpen,
    isVendorApplicationModalOpen,
    setVendorApplicationModalOpen,
    feeConfig,
    submitKyc,
    myKycSubmissions,
    kycSubmissions,
    submitVendorApplication,
    isAdminAuthModalOpen,
    setAdminAuthModalOpen,
    searchQuery,
    setSearchQuery,
  } = store;

  // Derive cart count and vendor email
  const cartCount = cartItems.length;

  /**
   * Dernière demande KYC de l'utilisateur connecté.
   * Sert à afficher le SUIVI (statut) dans la modale au lieu de reproposer
   * un formulaire quand le dossier est déjà en cours de traitement.
   */
  const myKycSubmission = (() => {
    const list =
      (myKycSubmissions && myKycSubmissions.length > 0 ? myKycSubmissions : kycSubmissions) || [];
    const email = (userProfile?.email || "").toLowerCase();
    const mine = list.filter(
      (k) =>
        (k.applicantId && userProfile?.id && k.applicantId === userProfile.id) ||
        (!!email && !!k.email && k.email.toLowerCase() === email)
    );
    if (mine.length === 0) return null;
    // Un dossier déjà APPROUVÉ prime sur une nouvelle demande en attente :
    // le membre vérifié ne doit jamais réapparaître comme « en attente ».
    const isApproved = (status: unknown) =>
      String(status || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .startsWith("approuv");
    return mine.find((k) => isApproved(k.status)) || mine[0];
  })();

  const router = useRouter();

  /**
   * Connexion / inscription : on NAVIGUE vers les pages dédiées (/login et
   * /register). Plus aucune fenêtre superposée : l'accès a sa propre URL, il
   * est partageable et le bouton « Retour » du navigateur fonctionne.
   */
  const handleOpenAuthModal = (mode: "login" | "signup" = "signup") => {
    if (isUserLoggedIn) return;
    router.push(mode === "login" ? "/login" : "/register");
  };

  // Sidebar state
  const [isSidebarOpen, setIsSidebarOpen] = React.useState(false);
  // Confirmation avant déconnexion
  const [showLogoutConfirm, setShowLogoutConfirm] = React.useState(false);

  // Recherche globale : le modal s'ouvre dès que l'utilisateur tape,
  // mais reste fermé après une navigation vers la boutique (le filtre est conservé).
  const [isSearchOpen, setIsSearchOpen] = React.useState(false);
  // Session locale : lue uniquement APRÈS montage (sinon divergence serveur/client)
  const [hasStoredSession, setHasStoredSession] = React.useState(false);

  React.useEffect(() => {
    try {
      setHasStoredSession(localStorage.getItem("fortia_user_logged_in") === "true");
    } catch {
      setHasStoredSession(false);
    }
  }, []);

  // ===== Recherche globale : ouverture du modal (bouton d'en-tête ou ⌘K) =====
  const openSearch = React.useCallback(() => setIsSearchOpen(true), []);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Le raccourci ⌘K/Ctrl+K ne s'active pas là où la recherche est masquée.
      if (hideHeaderSearch) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hideHeaderSearch]);

  const handleCloseSearch = () => {
    setIsSearchOpen(false);
    setSearchQuery("");
  };

  const handleNavigateFromSearch = () => {
    setIsSearchOpen(false);
  };

  // ===== PWA : initialisation du store d'installation + service worker (mises à jour auto) =====
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    initPwaStore();
    registerServiceWorker();
  }, []);

  // ===== Présence (« en ligne ») — toutes les 45 s =====
  // (L'abonnement push de l'appareil est géré par l'effet « activation par
  //  défaut » ci-dessous, qui couvre aussi les permissions déjà accordées.)
  React.useEffect(() => {
    if (typeof window === "undefined" || !isUserLoggedIn) return;
    const beat = () => {
      if (document.visibilityState === "visible") pingPresence();
    };
    beat();
    const timer = setInterval(beat, 45000);
    return () => clearInterval(timer);
  }, [isUserLoggedIn]);

  // Already granted: refresh registration on launch. Ask only on an explicit tap.
  const [notifPrompt, setNotifPrompt] = React.useState(false);
  const [notifPromptBusy, setNotifPromptBusy] = React.useState(false);

  React.useEffect(() => {
    const updatePrompt = () => {
      const eligible = isUserLoggedIn && !sessionChecking && getNotifSettings().enabled;
      setNotifPrompt(eligible && getNotificationPermission() === "default");
    };
    updatePrompt();
    window.addEventListener(nativePermissionEvent, updatePrompt);
    if (isUserLoggedIn && !sessionChecking && getNotifSettings().enabled && getNotificationPermission() === "granted") void connectPushDevice();
    return () => window.removeEventListener(nativePermissionEvent, updatePrompt);
  }, [isUserLoggedIn, sessionChecking]);

  const acceptNotifications = async () => {
    setNotifPromptBusy(true);
    try {
      const permission = await requestNotificationPermission();
      if (permission === "granted") await connectPushDevice();
    } finally {
      setNotifPromptBusy(false);
      setNotifPrompt(false);
    }
  };

  // Poll only the personal inbox, not the catalogue or the account's orders/KYC.
  React.useEffect(() => {
    if (!isUserLoggedIn || sessionChecking || !userProfile?.id) return;
    const owner = userProfile.id;
    let active: AbortController | null = null;
    const refresh = async () => {
      if (document.visibilityState !== "visible" || active) return;
      const version = readInboxVersion(owner);
      if (version === null) return;
      const controller = new AbortController();
      active = controller;
      try {
        const response = await fetch("/api/me?view=notifications", {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) return;
        const data = await response.json();
        if (controller.signal.aborted || !data.success || !Array.isArray(data.notifications)) return;
        applyInboxSnapshot(owner, version, data.notifications);
      } catch {
        // Keep the current inbox if the phone is offline.
      } finally {
        if (active === controller) active = null;
      }
    };
    const refreshOnReturn = () => { void refresh(); };
    const timer = setInterval(refreshOnReturn, 30000);
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshOnReturn);
      active?.abort();
    };
  }, [isUserLoggedIn, sessionChecking, userProfile?.id, readInboxVersion, applyInboxSnapshot]);

  // ===== Notifications système + bandeau « heads-up » à l'écran =====
  const seenNotifIdsRef = React.useRef<Set<string>>(new Set());
  const [headsUp, setHeadsUp] = React.useState<{
    id: string;
    title: string;
    message: string;
    linkTab: string;
  } | null>(null);

  /** Chemin interne correspondant au lien d'une notification. */
  const targetOfLink = React.useCallback((linkTab: string): string => {
    if (linkTab && linkTab.startsWith("messages:")) {
      return `/messages?c=${encodeURIComponent(linkTab.slice("messages:".length))}`;
    }
    switch (linkTab) {
      case "academy":
        return "/academy";
      case "marketplace":
      case "vendor":
        return "/professional?tab=products";
      case "instructor":
        return "/professional?tab=courses";
      case "services":
        return "/services";
      case "member":
      case "notifications":
        return "/member";
      default:
        return "/notifications";
    }
  }, []);

  // Fermeture automatique du bandeau après 7 secondes.
  React.useEffect(() => {
    if (!headsUp) return;
    const timer = setTimeout(() => setHeadsUp(null), 7000);
    return () => clearTimeout(timer);
  }, [headsUp]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const notifList = notifications || [];
    // Marquer silencieusement les notifications existantes au premier chargement
    if (seenNotifIdsRef.current.size === 0) {
      notifList.forEach((n) => n && n.id && seenNotifIdsRef.current.add(n.id));
      return;
    }
    const fresh = notifList.filter(
      (n) => n && n.id && !n.read && !seenNotifIdsRef.current.has(n.id)
    );
    notifList.forEach((n) => {
      if (n && n.id && !n.read && !seenNotifIdsRef.current.has(n.id)) {
        seenNotifIdsRef.current.add(n.id);
        if (!n.linkTab?.startsWith("messages:") && document.visibilityState === "visible") showSystemNotification({
          title: n.title || "FORTIA HUB",
          body: n.message || "",
          tag: n.id,
          data: { linkTab: n.linkTab || "" },
        });
      }
    });
    // Bandeau visible À L'ÉCRAN (application ouverte) pour la notification la plus récente.
    const latest = fresh[fresh.length - 1];
    if (latest) {
      setHeadsUp({
        id: latest.id,
        title: latest.title || "FORTIA HUB",
        message: latest.message || "",
        linkTab: latest.linkTab || "",
      });
    }
    // Nettoyage des ids qui n'existent plus (notifications supprimées)
    const existingIds = new Set(notifList.map((n) => n.id));
    seenNotifIdsRef.current = new Set(
      [...seenNotifIdsRef.current].filter((id) => existingIds.has(id))
    );
  }, [notifications]);

  return (
    <div className={`min-h-screen bg-[#021231] font-sans antialiased text-slate-100 flex flex-col ${isImmersivePage ? "" : navStyles.shellSpaced}`}>
      {/* Écran de chargement anti-flash : tant que la session n'est pas vérifiée
          (n'affiche jamais « reconnectez-vous » par erreur au rechargement) */}
      {sessionChecking && hasStoredSession && (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-[#021231]">
          <div className="w-14 h-14 rounded-2xl bg-[#D69E25]/20 border border-[#D69E25]/40 flex items-center justify-center">
            <span className="block w-6 h-6 border-2 border-[#D69E25] border-t-transparent rounded-full animate-spin" style={{ animationDuration: "1s" }} />
          </div>
          <p className="text-xs font-bold text-slate-400 animate-pulse">Chargement de votre session…</p>
        </div>
      )}
      {/* Top Navbar - masqué sur la page admin, la landing page et la messagerie */}
      {!isImmersivePage && (
        <Navbar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          isAdmin={isAdmin}
          setIsAdmin={setAdmin}
          onOpenSearch={openSearch}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          isUserLoggedIn={isUserLoggedIn}
          userEmail={userProfile.email}
          userName={userProfile.name}
          onLogout={() => setShowLogoutConfirm(true)}
          notifications={myNotifications || []}
          onMarkNotificationAsRead={markNotificationAsRead}
          onMarkAllNotificationsAsRead={markAllNotificationsAsRead}
          onDeleteNotification={deleteNotification}
          siteContent={siteContent}
          onOpenSidebar={() => setIsSidebarOpen(true)}
          isLandingPage={isLandingPage}
          hideSearch={hideHeaderSearch}
        />
      )}

      {/* Sidebar - masqué sur la landing page et la messagerie */}
      {!isImmersivePage && (
        <Sidebar
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
          isUserLoggedIn={isUserLoggedIn}
          onOpenAuthModal={handleOpenAuthModal}
        />
      )}

      {/* Mise à jour automatique : détecte un nouveau déploiement et
          recharge l'application (purge caches + service workers). */}
      <AppUpdateWatcher />

      {/* Main View Router */}
      {/* Main View Router — isolé : une erreur de page n'emporte plus
          l'en-tête, la navigation ni les modales. */}
      <main className="flex-1">
        <ErrorBoundary variant="page" label="page">
          {children}
        </ErrorBoundary>
      </main>

      {/* L’installation reste proposée sans recouvrir les achats ni les cartes. */}
      {(pathname === "/" || pathname === "/home") && <PWAInstallBanner placement="inline" />}

      {/* Admin Auth Modal */}
      <AdminAuthModal
        isOpen={isAdminAuthModalOpen}
        onClose={() => setAdminAuthModalOpen(false)}
        onSuccess={() => {
          setAdmin(true);
          setActiveTab("admin");
          setAdminAuthModalOpen(false);
        }}
      />

      {/* KYC Modal */}
      <KycModal
        isOpen={isKycModalOpen}
        onClose={() => setKycModalOpen(false)}
        feeConfig={feeConfig}
        onSubmitKyc={submitKyc}
        userId={userProfile?.id}
        existingSubmission={myKycSubmission}
      />

      {/* Vendor Application Modal */}
      <VendorApplicationModal
        isOpen={isVendorApplicationModalOpen}
        onClose={() => setVendorApplicationModalOpen(false)}
        onSubmitApplication={submitVendorApplication}
        isLoggedIn={isUserLoggedIn}
        userEmail={userProfile?.email}
        userName={userProfile?.name}
      />

      {/* Le panier ET le paiement sont des PAGES dédiées (/cart, étape 2) :
          plus aucune fenêtre de paiement dans le shell global. */}

      {/* La connexion / l'inscription sont des PAGES dédiées (/login,
          /register) : plus aucune fenêtre superposée ici. */}

      {/* Persistent Bottom Navigation Bar - masqué sur la page admin, la landing page et la messagerie */}
      {!isImmersivePage && (
        <BottomNavbar isUserLoggedIn={isUserLoggedIn} cartCount={cartCount} />
      )}

      {/* Modal de résultats de recherche globale (barre de recherche navbar → boutique) */}
      {!isImmersivePage && !hideHeaderSearch && (
        <AnimatePresence>
          {isSearchOpen && (
            <SearchResultsModal
              onClose={handleCloseSearch}
              onNavigate={handleNavigateFromSearch}
            />
          )}
        </AnimatePresence>
      )}

      {/* Bandeau de secours : uniquement si le navigateur a ignoré la demande
          automatique (sinon l'appareil est déjà abonné sans aucune action). */}
      {notifPrompt && !isMessagesPage && !isCourseReader && (
        <div className="fixed bottom-24 sm:bottom-28 left-1/2 -translate-x-1/2 z-[85] w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-[#011D46] border border-[#D69E25]/40 shadow-2xl p-4">
          <p className="text-xs font-black text-white flex items-center gap-2">
            🔔 Activer les notifications
          </p>
          <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">
            Votre navigateur demande une confirmation : autorisez les notifications pour recevoir
            les messages, devis et paiements même application fermée.
          </p>
          <button
            type="button"
            onClick={acceptNotifications}
            disabled={notifPromptBusy}
            className="mt-3 w-full py-2.5 rounded-xl bg-[#D69E25] text-[#021231] text-[11px] font-black hover:bg-amber-400 transition disabled:opacity-60"
          >
            {notifPromptBusy ? "Activation…" : "Activer les notifications"}
          </button>
        </div>
      )}

      {/* Bandeau « heads-up » : la notification s'affiche À L'ÉCRAN (haut),
          puis disparaît après 7 s — clic = ouvrir la page concernée. */}
      {headsUp && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[130] w-[calc(100%-1.5rem)] max-w-md">
          <button
            type="button"
            onClick={() => {
              const target = targetOfLink(headsUp.linkTab);
              setHeadsUp(null);
              router.push(target);
            }}
            className="w-full text-left rounded-2xl bg-[#011D46] border border-[#D69E25]/60 shadow-2xl shadow-black/50 p-3.5 flex items-start gap-3 active:scale-[0.99] transition"
          >
            <span className="w-10 h-10 rounded-xl bg-[#D69E25]/15 border border-[#D69E25]/40 flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5 text-[#D69E25]" />
            </span>
            <span className="min-w-0 flex-1 block">
              <span className="block text-[12px] font-black text-white leading-tight">
                {headsUp.title}
              </span>
              <span className="block text-[11px] text-slate-300 leading-snug line-clamp-2 mt-0.5">
                {headsUp.message}
              </span>
              <span className="block text-[10px] font-bold text-[#D69E25] mt-1">
                Toucher pour ouvrir
              </span>
            </span>
          </button>
        </div>
      )}


      {/* Confirmation de déconnexion */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl p-6 text-center space-y-5 border border-slate-200">
            <div className="w-16 h-16 mx-auto rounded-full bg-red-50 border-2 border-red-200 flex items-center justify-center">
              <span className="text-red-500 text-2xl">⏻</span>
            </div>
            <div className="space-y-1.5">
              <h3 className="text-lg font-black text-[#021231]">Se déconnecter ?</h3>
              <p className="text-xs text-slate-500 font-medium leading-relaxed">
                Voulez-vous vraiment vous déconnecter de votre compte FORTIA HUB ?
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => setShowLogoutConfirm(false)}
                className="py-3 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 font-bold text-xs transition"
              >
                Annuler
              </button>
              <button
                onClick={() => {
                  setShowLogoutConfirm(false);
                  logoutUser();
                }}
                className="py-3 rounded-xl bg-gradient-to-r from-red-500 to-red-700 text-white font-black text-xs shadow-lg shadow-red-500/25 transition hover:brightness-110"
              >
                Se déconnecter
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
