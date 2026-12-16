"use client";

import React from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAppStore } from "@/lib/store/AppStore";
import { useActiveSection } from "@/lib/store/useActiveSection";
import type { Certificate } from "@/lib/types";
import { Navbar } from "@/components/Navbar";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { BottomNavbar } from "@/components/BottomNavbar";
import { PWAInstallBanner } from "@/components/PWAInstallBanner";
import { AppUpdateWatcher } from "@/components/AppUpdateWatcher";
import { AdminAuthModal } from "@/components/AdminAuthModal";
import { CoursePlayerModal } from "@/components/CoursePlayerModal";
import { KycModal } from "@/components/KycModal";
import { VendorApplicationModal } from "@/components/VendorApplicationModal";
import { Sidebar } from "@/components/layout/Sidebar";
import { FloatingAiAssistant } from "@/components/FloatingAiAssistant";
import { SearchResultsModal } from "@/components/SearchResultsModal";
import { AnimatePresence } from "motion/react";
import { Search, X, Bell } from "lucide-react";
import { registerServiceWorker } from "@/app/registerServiceWorker";
import { initPwaStore } from "@/lib/pwa/pwaStore";
import {
  showSystemNotification,
  getNotificationPermission,
  requestNotificationPermission,
  subscribeToPush,
} from "@/lib/services/appNotifications";
import { pingPresence } from "@/lib/services/messagingClient";
import { registerFcmToken } from "@/lib/services/fcmClient";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAdminPage = pathname === "/admin";
  // `/` et `/landing` : la landing marketing historique (sans navbar ni barre du bas)
  const isLandingPage = pathname === "/landing";
  // `/messages` : messagerie pédagogique = page IMMERSIVE plein écran
  // (pas d'en-tête, pas de barre du bas, pas de marge basse : le composeur
  //  reste collé au bas de l'écran et rien ne recouvre la conversation).
  const isMessagesPage = pathname === "/messages";
  const isImmersivePage = isAdminPage || isLandingPage || isMessagesPage;
  // Pages où la barre de recherche de l'en-tête est MASQUÉE : parcours dédiés
  // (espace membre, prestations, espace vendeur, espace formateur).
  const hideHeaderSearch =
    pathname === "/member" ||
    pathname === "/services" ||
    pathname === "/vendor" ||
    pathname === "/instructor" ||
    pathname === "/cart" ||
    pathname === "/library" ||
    pathname === "/blog" ||
    pathname.startsWith("/service") ||
    pathname.startsWith("/vendorstore");
  const store = useAppStore();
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
    selectedCourseForPlayer,
    setSelectedCourseForPlayer,
    isKycModalOpen,
    setKycModalOpen,
    isVendorApplicationModalOpen,
    setVendorApplicationModalOpen,
    feeConfig,
    submitKyc,
    myKycSubmissions,
    kycSubmissions,
    submitVendorApplication,
    addToCart,
    rateCourse,
    recordCourseProgress,
    grantCertificate,
    ensureCourseEnrollment,
    isAdminAuthModalOpen,
    setAdminAuthModalOpen,
    searchQuery,
    setSearchQuery,
    refreshPlatformData,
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

  // ===== Accès à une formation : obligatoirement payée / achetée =====
  const playerCourse = selectedCourseForPlayer;
  const playerHasAccess =
    !!playerCourse &&
    isUserLoggedIn &&
    !!userProfile &&
    (Number(playerCourse.price) === 0 ||
      (userProfile.enrolledCourseIds || []).includes(playerCourse.id) ||
      (userProfile.purchasedProductIds || []).includes(playerCourse.id) ||
      (store.marketplaceOrders || []).some(
        (o) =>
          (o.productId === playerCourse.id ||
            (o.productTitle || "").toLowerCase() === (playerCourse.title || "").toLowerCase()) &&
          (o.buyerEmail || "").toLowerCase() === (userProfile.email || "").toLowerCase()
      ));

  const handleBuyCourseFromPlayer = () => {
    if (!playerCourse) return;
    addToCart({
      id: playerCourse.id,
      type: "course",
      title: playerCourse.title,
      price: Number(playerCourse.price) || 0,
      image: playerCourse.image || "",
      categoryLabel: playerCourse.categoryLabel,
    });
    setSelectedCourseForPlayer(null);
    // Un seul chemin d'achat : le panier, avec l'étape paiement déjà ouverte.
    router.push("/cart?payer=1");
  };

  // Progression déjà enregistrée + délivrance de l'attestation (compte membre)
  const playerInitialProgress =
    playerCourse && userProfile?.courseProgress ? userProfile.courseProgress[playerCourse.id] || 0 : 0;

  const handleEarnedCertificate = (certificate: Certificate) => {
    if (!playerCourse) return;
    grantCertificate(certificate);
    ensureCourseEnrollment(playerCourse.id);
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

  // ===== Notifications : ACTIVATION PAR DÉFAUT sur chaque appareil =====
  // 1) permission déjà accordée → (ré)enregistrement immédiat du jeton ;
  // 2) permission « default » → demande immédiate, puis nouvel essai au premier
  //    geste (les navigateurs exigent un clic pour afficher l'invite) ;
  // 3) si le navigateur ignore la demande, un bandeau discret reste proposé.
  const [notifPrompt, setNotifPrompt] = React.useState(false);
  const [notifPromptBusy, setNotifPromptBusy] = React.useState(false);

  const subscribeThisDevice = React.useCallback(async () => {
    // Canal principal : Web Push VAPID (fiable, fonctionne application fermée).
    // FCM uniquement en appoint si VAPID n'a pas pu s'abonner.
    const ok = await subscribeToPush();
    if (!ok) await registerFcmToken();
    return ok;
  }, []);

  React.useEffect(() => {
    if (typeof window === "undefined" || !isUserLoggedIn) return;

    const current = getNotificationPermission();
    if (current === "granted") {
      subscribeThisDevice().catch(() => {});
      setNotifPrompt(false);
      return;
    }
    // Refus explicite de l'utilisateur : on respecte son choix.
    if (current !== "default") return;

    let cancelled = false;

    const askAndSubscribe = async () => {
      try {
        const permission = await requestNotificationPermission();
        if (cancelled) return false;
        if (permission === "granted") {
          await subscribeThisDevice();
          setNotifPrompt(false);
          return true;
        }
        if (permission === "default") setNotifPrompt(true);
      } catch {
        setNotifPrompt(true);
      }
      return false;
    };

    // Tentative immédiate (PWA / navigateurs qui l'acceptent sans geste).
    askAndSubscribe();

    // Premier geste utilisateur : nouvelle tentative (exigée par Chrome/Safari).
    const events: Array<keyof WindowEventMap> = ["pointerdown", "touchstart", "click", "keydown"];
    const onFirstGesture = () => {
      cleanup();
      if (getNotificationPermission() === "default") askAndSubscribe();
    };
    const cleanup = () =>
      events.forEach((name) => window.removeEventListener(name, onFirstGesture, true));
    events.forEach((name) => window.addEventListener(name, onFirstGesture, true));

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [isUserLoggedIn, subscribeThisDevice]);

  const acceptNotifications = async () => {
    setNotifPromptBusy(true);
    try {
      const permission = await requestNotificationPermission();
      if (permission === "granted") await subscribeThisDevice();
    } catch {
      // ignore
    }
    setNotifPromptBusy(false);
    setNotifPrompt(false);
  };

  // ===== Notifications "comme une app" : rafraîchissement périodique (quasi temps réel) =====
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    let interval: ReturnType<typeof setInterval> | null = null;
    if (isUserLoggedIn) {
      // Rafraîchit les données (notifications, commandes…) toutes les 60 secondes
      interval = setInterval(() => {
        refreshPlatformData().catch(() => {});
      }, 20000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isUserLoggedIn, refreshPlatformData]);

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
        return "/vendor";
      case "instructor":
        return "/instructor";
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
        showSystemNotification({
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
    <div className={`min-h-screen bg-[#021231] font-sans antialiased text-slate-100 flex flex-col ${isImmersivePage ? "" : "pb-24 sm:pb-28"}`}>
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

      {/* ===== BARRE DE RECHERCHE SOUS L'EN-TÊTE (app mobile / tablette) =====
          Elle reste FIXE au défilement (sticky sous le header de 64 px) et
          n'encombre plus l'en-tête. Le modal de résultats s'ouvre au focus. */}
      {!isImmersivePage && !hideHeaderSearch && (
        <div className="lg:hidden sticky top-16 z-30 bg-[#021231]/95 backdrop-blur-md border-b border-[#D69E25]/20">
          <div className="max-w-7xl mx-auto px-3 py-2">
            <div className="flex items-center gap-2 h-11 px-3 rounded-2xl bg-[#011D46]/90 border border-[#D69E25]/30 focus-within:border-[#D69E25] transition">
              <Search className="w-4 h-4 text-[#D69E25] shrink-0" />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                onFocus={openSearch}
                placeholder="Rechercher une formation, un produit, un service…"
                aria-label="Rechercher"
                enterKeyHint="search"
                autoComplete="off"
                className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder-slate-400 focus:outline-none"
              />
              {searchQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="text-slate-400 hover:text-white transition shrink-0"
                  aria-label="Effacer la recherche"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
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

      {/* PWA Install Prompt Banner */}
      <PWAInstallBanner />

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

      {/* Course Player Modal */}
      {selectedCourseForPlayer && (
        <CoursePlayerModal
          course={selectedCourseForPlayer}
          onClose={() => setSelectedCourseForPlayer(null)}
          studentName={userProfile.name}
          onRateCourse={(courseId, rating) => rateCourse(courseId, rating)}
          hasAccess={playerHasAccess}
          isLoggedIn={isUserLoggedIn}
          onBuyCourse={handleBuyCourseFromPlayer}
          onRequireLogin={() => handleOpenAuthModal("login")}
          initialProgress={playerInitialProgress}
          onProgressChanged={(pct) => {
            if (playerCourse) {
              recordCourseProgress(playerCourse.id, pct);
              ensureCourseEnrollment(playerCourse.id);
            }
          }}
          onCertificateEarned={handleEarnedCertificate}
          userAccountId={userProfile?.id}
        />
      )}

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
        <BottomNavbar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          isUserLoggedIn={isUserLoggedIn}
          onOpenAuthModal={handleOpenAuthModal}
          isLandingPage={isLandingPage}
          cartCount={cartCount}
        />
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

      {/* Robot IA Fortia flottant (masqué dans la messagerie : il recouvrirait le composeur) */}
      {/* Bandeau de secours : uniquement si le navigateur a ignoré la demande
          automatique (sinon l'appareil est déjà abonné sans aucune action). */}
      {notifPrompt && !isMessagesPage && (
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

      {!isMessagesPage && <FloatingAiAssistant />}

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