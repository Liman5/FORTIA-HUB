"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useAppStore } from "@/lib/store/AppStore";
import { AdminHeader } from "./AdminHeader";
import { AdminSidebar, AdminModuleKey } from "./AdminSidebar";
import { AdminProtectionPanel } from "./AdminProtectionPanel";
import Link from "next/link";
import { AdminStatsModule } from "./AdminStatsModule";
import { AdminCourseCategoriesPanel } from "./AdminCourseCategoriesPanel";
import { CampaignStudio } from "./CampaignStudio";
import { AdminBannersPanel } from "./AdminBannersPanel";
import { AdminVendorVerificationsPanel } from "./AdminVendorVerificationsPanel";
import { AdminAdminsPanel } from "./AdminAdminsPanel";
import { AdminBlogPanel } from "./AdminBlogPanel";
import { AdminModerationPanel } from "./AdminModerationPanel";
import { AdminDemoDataPanel } from "./demo/AdminDemoDataPanel";
import { AdminReviewsPanel } from "./AdminReviewsPanel";
import AdminLegalPanel from "./AdminLegalPanel";
import { apiWritePlatform } from "@/lib/services/platformWrite";
import type { DigitalProduct } from "@/lib/types";
import { normalizeAdminRole } from "@/lib/shared/adminRoles";
import { AdminDashboard } from "@/components/AdminDashboard";
import { FloatingAiAssistant } from "@/components/FloatingAiAssistant";
import { Lock, ShieldCheck, Eye, EyeOff } from "lucide-react";
import { Logo } from "@/components/Logo";

/**
 * AdminModernPage - Nouveau panneau d'administration moderne
 * - Header avec horloge temps réel, mode nuit, notifications, déconnexion
 * - Sidebar avec navigation par modules
 * - Module Statistiques Globales avec charts SVG
 * - Modules existants (formations, produits, etc.) rendus via AdminDashboard
 */
export function AdminModernPage() {
  const router = useRouter();
  const store = useAppStore();
  const [activeModule, setActiveModule] = useState<AdminModuleKey>("stats");
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const closeSidebar = React.useCallback(() => {
    setIsSidebarOpen(false);
    if (window.innerWidth < 1024) document.getElementById("admin-menu-trigger")?.focus();
  }, []);
  React.useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const reset = () => { if (media.matches) setIsSidebarOpen(false); };
    media.addEventListener("change", reset);
    return () => media.removeEventListener("change", reset);
  }, []);
  React.useEffect(() => {
    if (!isSidebarOpen) return;
    const previous = document.body.style.overflowY;
    document.body.style.overflowY = "hidden";
    return () => { document.body.style.overflowY = previous; };
  }, [isSidebarOpen]);
  // Connexion administrateur affichée directement sur la page /admin
  // (cette page n'est pas enveloppée dans AppShell : la fenêtre globale n'y existe pas).
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  // Charge les données sensibles (commandes, KYC, retraits, support…) via
  // l'endpoint protégé : elles ne sont plus incluses dans le sync public.
  // Charge aussi le catalogue COMPLET (brouillons inclus) : l'administration
  // doit voir toutes les formations, pas seulement la première page.
  React.useEffect(() => {
    store.loadAdminData();
    store.loadAllCourses();
  }, [store.loadAdminData, store.loadAllCourses]);

  const {
    isAdmin,
    logoutUser,
    notifications,
    markAllNotificationsAsRead,
    courses,
    marketplaceProducts,
    services,
    serviceQuotes,
    feeConfig,
    setFeeConfig,
    kycSubmissions,
    approveKyc,
    addCourse,
    updateCourse,
    deleteCourse,
    addProduct,
    updateProduct,
    deleteProduct,
    siteContent,
    updateSiteContent,
    stores,
    deleteStore,
    vendorApplications,
    marketplaceOrders,
    payoutRequests,
    marketplaceConfig,
    postPurchaseSubmissions,
    deleteSupportSubmission,
    approveStore,
    suspendStore,
    approveVendorApplication,
    rejectVendorApplication,
    approvePayout,
    updateMarketplaceConfig,
    trainingCenters,
    courseCategories,
    addCourseCategory,
    updateCourseCategory,
    deleteCourseCategory,
    toggleCourseFeatured,
    instructorCommissions,
    instructorStoragePurchases,
    adminAddInstructor,
    suspendInstructorCourse,
    deleteInstructorCourse,
    addService,
    updateService,
    deleteService,
    toggleServiceActive,
    siteBanners,
    addBanner,
    updateBanner,
    deleteBanner,
    toggleBannerActive,
    blogPosts,
    setBlogPosts,
  } = store;

  // Session administrateur confirmée → (re)charge les collections réservées
  // et récupère le RÔLE (seul un superadmin gère les comptes administrateurs).
  const [adminRole, setAdminRole] = React.useState("");
  const [roleError, setRoleError] = React.useState(false);
  const [roleRetry, setRoleRetry] = React.useState(0);

  React.useEffect(() => {
    if (!isAdmin) { setAdminRole(""); return; }
    const controller = new AbortController();
    setRoleError(false);
    let token = "";
    try { token = localStorage.getItem("fortia_admin_token") || ""; } catch {}
    fetch("/api/admin/session", {
      cache: "no-store",
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
      .then(async res => {
        const json = await res.json();
        if (controller.signal.aborted) return;
        if (!res.ok || !json?.isAdmin || !json.admin?.role) throw new Error("Session non confirmée");
        setAdminRole(String(json.admin.role));
      })
      .catch(() => { if (!controller.signal.aborted) setRoleError(true); });
    store.loadAdminData();
    return () => controller.abort();
  }, [isAdmin, store.loadAdminData, roleRetry]);

  // Superadministrateur ? (comparaison normalisée : superadmin, super_admin…)
  const roleKey = normalizeAdminRole(adminRole);
  const canManageAdmins = roleKey === "superadmin";
  const canManageUsers = roleKey === "superadmin" || roleKey === "general";

  // Modules visibles selon le profil :
  //   superviseur / général / superadmin → tous (le serveur refuse les écritures
  //   du superviseur) ; financier → finance ; vérificateur KYC → KYC.
  const allowedModules: AdminModuleKey[] | undefined =
    roleKey === "financier"
      ? ["stats", "marketplace", "devis", "frais", "protection"]
      : roleKey === "kyc"
        ? ["stats", "kyc"]
        : undefined;

  const isReadOnlyRole = roleKey === "superviseur";

  if (!isAdmin) {
    return (
      <div className="admin-login">
        <div className="admin-login-intro">
          <div className="admin-login-logo"><Logo variant="full" size="lg" tagline="ESPACE ADMINISTRATION" /></div>
          <div className="admin-login-icon"><Lock className="w-7 h-7" /></div>
          <p className="admin-eyebrow">FORTIA HUB · ACCÈS RÉSERVÉ</p>
          <h1 className="admin-module-title">Espace Administration Sécurisé</h1>
          <p className="admin-module-subtitle">
            Connectez-vous pour gérer la plateforme en toute sécurité.
          </p>
        </div>
        {/* ===== CONNEXION ADMINISTRATEUR (directement sur la page) =====
            La page /admin n'est pas enveloppée dans AppShell : la fenêtre de
            connexion globale n'y est pas montée. Le formulaire est donc ici,
            visible sans aucun clic. */}
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            setLoginError("");
            setLoginLoading(true);
            try {
              const res = await fetch("/api/admin/auth", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  email: loginEmail.trim().toLowerCase(),
                  password: loginPassword,
                }),
              });
              const json = await res.json().catch(() => null);
              if (!res.ok || !json?.token) {
                setLoginError(json?.error || "Identifiants administrateur invalides.");
                return;
              }
              try {
                localStorage.setItem("fortia_admin_token", json.token);
              } catch {}
              setAdminRole("");
              setLoginPassword("");
              setShowPassword(false);
              store.setAdmin(true);
              store.setAdminAuthModalOpen(false);
            } catch {
              setLoginError("Connexion au serveur impossible. Vérifiez le réseau puis réessayez.");
            } finally {
              setLoginLoading(false);
            }
          }}
          className="admin-login-card space-y-4"
        >
          <div className="flex items-center gap-2 pb-1">
            <ShieldCheck className="w-4 h-4 text-[#D69E25]" />
            <span className="text-[11px] font-black text-[#D69E25] uppercase tracking-wider">
              Connexion administrateur
            </span>
          </div>

          <div>
            <label htmlFor="admin-email" className="block text-sm font-semibold mb-2">
              Adresse e-mail administrateur
            </label>
            <input
              id="admin-email"
              type="email"
              required
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              placeholder="admin@fortia-hub.com"
              autoComplete="username"
              className="admin-login-input"
            />
          </div>

          <div>
            <label htmlFor="admin-password" className="block text-sm font-semibold mb-2">Mot de passe</label>
            <div className="admin-password-wrap">
            <input
              id="admin-password"
              type={showPassword ? "text" : "password"}
              required
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
              className="admin-login-input"
            />
            <button type="button" className="admin-icon-btn" aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"} onClick={() => setShowPassword(v => !v)}>{showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}</button>
            </div>
          </div>

          {loginError && (
            <p role="alert" className="text-xs font-bold text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl p-3">
              {loginError}
            </p>
          )}

          <button
            type="submit"
            disabled={loginLoading}
            className="w-full min-h-12 py-3 bg-[#D69E25] text-[#021231] font-black text-sm rounded-xl hover:bg-amber-400 transition flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Lock className="w-4 h-4" />
            <span>{loginLoading ? "Connexion…" : "Se connecter"}</span>
          </button>
        </form>
      </div>
    );
  }

  if (!adminRole) {
    return (
      <div className="admin-workspace flex items-center justify-center p-5">
        <section className="admin-module-heading max-w-md w-full">
          <div className="space-y-3">
            <p className="admin-eyebrow">FORTIA HUB · ADMINISTRATION</p>
            <h1 className="admin-module-title">{roleError ? "Session à vérifier" : "Vérification de la session"}</h1>
            <p role="status" className="admin-module-subtitle">{roleError ? "Impossible de confirmer votre accès. Réessayez ou reconnectez-vous." : "Chargement sécurisé de vos autorisations…"}</p>
            {roleError && <div className="flex flex-wrap gap-2">
              <button className="px-4 py-3 rounded-xl bg-[#D69E25] text-[#021231] font-bold" onClick={() => setRoleRetry(v => v + 1)}>Réessayer</button>
              <button className="px-4 py-3 rounded-xl border border-slate-500 font-semibold" onClick={() => { logoutUser(); router.push("/"); }}>Se reconnecter</button>
            </div>}
          </div>
        </section>
      </div>
    );
  }

  const handleLogout = () => {
    setAdminRole("");
    logoutUser();
    router.push("/");
  };

  const handleOpenNotifications = () => {
    router.push("/notifications");
  };

  // Badges pour la sidebar
  const pendingKyc = kycSubmissions.filter((k) => String(k.status).includes("ttente")).length;
  const pendingPayouts = payoutRequests.filter((p) => String(p.status).includes("ttente")).length;
  const pendingSupport = postPurchaseSubmissions.filter(
    (s) => String(s.status).includes("n cours") || String(s.status).includes("Transmis")
  ).length;
  const pendingQuotes = serviceQuotes.filter(
    (q) => String(q.status).includes("Reç") || String(q.status).includes("En cours")
  ).length;

  const badges: Partial<Record<AdminModuleKey, number>> = {
    kyc: pendingKyc,
    marketplace: pendingPayouts,
    support: pendingSupport,
    devis: pendingQuotes,
  };

  // Mapping AdminModuleKey -> ancien activeTab AdminDashboard
  const moduleToLegacyTab: Record<AdminModuleKey, "stats" | "users" | "site_content" | "courses" | "products" | "services" | "quotes" | "kyc" | "fees" | "marketplace" | "support" | "instructors"> = {
    protection: "support",
    legal: "site_content",
    reviews: "support",
    stats: "stats",
    users: "users",
    formations: "courses",
    produits: "products",
    services: "services",
    // Le module « Bannières du Site » rend SON PROPRE panneau : la valeur de
    // repli ci-dessous n'est jamais utilisée (AdminDashboard n'est pas monté
    // pour ce module) — aucune intégration au CMS.
    campagnes: "site_content",
    bannieres: "site_content",
    // Le module « Vérification Boutique » rend son propre panneau.
    boutiques: "marketplace",
    marketplace: "marketplace",
    support: "support",
    assistance: "support",
    formateurs: "instructors",
    kyc: "kyc",
    devis: "quotes",
    frais: "fees",
    cms: "site_content",
    // Le module « Administrateurs » rend son propre panneau (aucun onglet CMS).
    admins: "site_content",
    blog: "site_content",
    moderation: "support",
    // Le module « Données de démonstration » rend son propre panneau.
    demo: "stats",
  };

  const MODULE_TITLES: Record<AdminModuleKey, { title: string; subtitle: string }> = {
    protection: { title: "Fortia Protection", subtitle: "Suivi pédagogique, tranches simulées, preuves et litiges" },
    legal: { title: "Documents juridiques", subtitle: "Conditions générales, confidentialité et versions publiées" },
    stats: { title: "Vue d’ensemble", subtitle: "Indicateurs et suivi des opérations de Fortia Hub" },
    reviews: {
      title: "Avis & Signalements",
      subtitle: "Modération des avis vérifiés et des contenus signalés (extraits uniquement)",
    },
    users: {
      title: "Utilisateurs de la plateforme",
      subtitle: "Membres, formateurs, vendeurs, freelances, entreprises et administrateurs",
    },
    formations: { title: "Gestion des Formations", subtitle: "Catalogue des formations certifiantes de l'académie" },
    produits: { title: "Gestion des Produits Numériques", subtitle: "Produits digitaux disponibles sur la marketplace" },
    services: { title: "Services Agence", subtitle: "Packages de services proposés par l'agence FORTIA" },
    campagnes: {title:"Campagnes & Événements",subtitle:"Programmation, créations et statistiques"},
    bannieres: {
      title: "Bannières du Site",
      subtitle: "Bandeau animé du haut de site : image R2, animation, bouton (lien interne/externe) et durée d'affichage",
    },
    marketplace: { title: "Boutiques et finances", subtitle: "Boutiques, retraits et commissions" },
    boutiques: {
      title: "Historique des boutiques",
      subtitle: "Anciennes candidatures conservées à titre de suivi ; la vérification professionnelle autorise les activités",
    },
    assistance: {title:"Assistance clientèle",subtitle:"Messagerie privée et suivi des demandes"},
    support: { title: "Support Post-Achat", subtitle: "Demandes de support des clients après achat" },
    formateurs: { title: "Centres et formateurs", subtitle: "Gestion des centres, contenus, stockage et commissions" },
    kyc: { title: "Vérification professionnelle", subtitle: "Un dossier particulier ou entreprise pour vendre, former et proposer des prestations" },
    devis: { title: "Demandes de Devis", subtitle: "Devis reçus pour les services de l'agence" },
    frais: { title: "Tarifs de vérification", subtitle: "Éventuels frais du dossier professionnel unique, selon le type de compte" },
    cms: { title: "Contenu du Site (CMS)", subtitle: "Éditeur de contenu temps réel pour le site" },
    admins: {
      title: "Comptes administrateurs",
      subtitle: "Création des admins par le superadministrateur · mot de passe unique par compte · superadmin insupprimable",
    },
    blog: {
      title: "Blog & Articles",
      subtitle: "Publication d'articles : image facultative, couleur d'accent, style de vignette et visibilité",
    },
    moderation: {
      title: "Modération des contenus",
      subtitle: "Formations et produits suspendus : motif, fonds gelés, demande d'examen et rétablissement",
    },
    demo: {
      title: "Données de démonstration",
      subtitle: "Contenus créés par le seed : comptage réel et suppression complète",
    },
  };

  const currentMeta = MODULE_TITLES[activeModule];

  return (
    <div className="admin-workspace">
      {/* Header admin avec horloge temps réel */}
      <AdminHeader
        notifications={notifications}
        onMarkAllNotificationsAsRead={markAllNotificationsAsRead}
        onOpenNotifications={handleOpenNotifications}
        onLogout={handleLogout}
        onOpenMenu={() => setIsSidebarOpen(true)}
        menuOpen={isSidebarOpen}
      />

      <div className="admin-workspace-layout">
        {/* Sidebar modules */}
        <AdminSidebar
          activeModule={activeModule}
          onModuleChange={module => { if(module==="assistance"){router.push("/admin/assistance");return;} setActiveModule(module); window.scrollTo({ top: 0, behavior: "instant" }); }}
          isOpen={isSidebarOpen}
          onClose={closeSidebar}
          badges={badges}
          allowAdmins={canManageAdmins}
          allowedModules={allowedModules}
          allowUsers={canManageUsers}
          allowLegal={canManageUsers}
          allowAssistance={canManageUsers||isReadOnlyRole}
        />

        {/* Contenu principal */}
        <main className="admin-main" inert={isSidebarOpen}>
          {/* Profil SUPERviseur : lecture seule (le serveur refuse toute écriture) */}
          {isReadOnlyRole && (
            <div className="flex items-center gap-3 bg-[#D69E25]/10 border border-[#D69E25]/40 rounded-2xl px-4 py-3">
              <ShieldCheck className="w-4 h-4 text-[#D69E25] shrink-0" />
              <p className="text-[11px] font-bold text-[#D69E25]">
                Profil superviseur : consultation uniquement. Aucune modification, suppression ni
                téléversement n&apos;est autorisé.
              </p>
            </div>
          )}

          {/* En-tête de module */}
          <div className="admin-module-heading">
            <div>
              <p className="admin-eyebrow">Administration / {activeModule === "stats" ? "Pilotage" : "Gestion"}</p>
              <h1 className="admin-module-title">{currentMeta.title}</h1>
              <p className="admin-module-subtitle">{currentMeta.subtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 empty:hidden">
              {activeModule === "formations" && (
                <button
                  onClick={() => {
                    const dash = document.querySelector("[data-admin-actions]");
                    // Déclenche l'ajout via le state local du dashboard
                    window.dispatchEvent(new CustomEvent("admin:add-course"));
                  }}
                  className="px-4 py-2.5 bg-[#D69E25] text-[#021231] font-bold text-xs rounded-xl hover:bg-amber-400 transition flex items-center gap-2 shadow-lg"
                >
                  <span className="text-base leading-none">+</span> Ajouter une Formation
                </button>
              )}
              {activeModule === "support" && (canManageUsers||isReadOnlyRole) && (
                <Link href="/admin/assistance" className="px-4 py-2.5 border border-slate-500 rounded-xl font-bold text-xs">Assistance clientèle</Link>
              )}
              {activeModule === "produits" && (
                <button
                  onClick={() => window.dispatchEvent(new CustomEvent("admin:add-product"))}
                  className="px-4 py-2.5 bg-[#D69E25] text-[#021231] font-bold text-xs rounded-xl hover:bg-amber-400 transition flex items-center gap-2 shadow-lg"
                >
                  <span className="text-base leading-none">+</span> Ajouter un Produit
                </button>
              )}
            </div>
          </div>

          {/* Rendu du module actif */}
          {activeModule === "stats" ? (
            <AdminStatsModule
              siteContent={siteContent}
              courses={courses}
              digitalProducts={marketplaceProducts as any}
              serviceQuotes={serviceQuotes}
              kycSubmissions={kycSubmissions}
              stores={stores}
              marketplaceOrders={marketplaceOrders}
              payoutRequests={payoutRequests}
              vendorApplications={vendorApplications}
              services={services}
              postPurchaseSubmissions={postPurchaseSubmissions}
              trainingCenters={trainingCenters}
              instructorCommissions={instructorCommissions}
            />
          ) : activeModule === "campagnes" ? <CampaignStudio/> : activeModule === "bannieres" ? (
            /* ===== MODULE INDÉPENDANT : BANNIÈRES DU SITE =====
               Panneau dédié — aucun passage par le tableau de bord CMS. */
            <AdminBannersPanel
              banners={siteBanners}
              onAdd={addBanner}
              onUpdate={updateBanner}
              onDelete={deleteBanner}
              onToggleActive={toggleBannerActive}
            />
          ) : activeModule === "blog" ? (
            /* ===== MODULE INDÉPENDANT : BLOG & ARTICLES ===== */
            <AdminBlogPanel
              posts={blogPosts}
              onPostsChange={(next) => setBlogPosts(next as any)}
              onRefresh={() => store.refreshPlatformData?.()}
            />
          ) : activeModule === "moderation" ? (
            /* ===== MODULE INDÉPENDANT : MODÉRATION DES CONTENUS ===== */
            <AdminModerationPanel
              courses={courses}
              products={marketplaceProducts as unknown as DigitalProduct[]}
              onRestore={async (targetType, id) => {
                const res = await apiWritePlatform("restore-content", { targetType, targetId: id });
                if (res.success) {
                  alert("Contenu rétabli : il est republié et ses fonds sont dégelés.");
                  await store.refreshPlatformData?.();
                  await store.loadAdminData?.();
                } else {
                  alert(res.error || "Rétablissement impossible.");
                }
              }}
            />
          ) : activeModule === "protection" ? (
            <AdminProtectionPanel canWrite={canManageUsers || roleKey === "financier"} />
          ) : activeModule === "legal" ? (
            canManageUsers ? <AdminLegalPanel /> : <p>Accès réservé.</p>
          ) : activeModule === "reviews" ? (
            <AdminReviewsPanel />
          ) : activeModule === "boutiques" ? (
            /* ===== MODULE INDÉPENDANT : VÉRIFICATION BOUTIQUE =====
               Candidatures vendeurs isolées de Marketplace, avec toutes les
               informations du candidat avant approbation. */
            <AdminVendorVerificationsPanel />
          ) : activeModule === "admins" ? (
            /* ===== COMPTES ADMINISTRATEURS (superadmin uniquement) ===== */
            <AdminAdminsPanel />
          ) : activeModule === "demo" ? (
            /* ===== DONNEES DE DEMONSTRATION (seed) ===== */
            <AdminDemoDataPanel />
          ) : (
            <>
              {/* Catégories de formations : créées/modifiées en base */}
              {activeModule === "formations" && (
                <AdminCourseCategoriesPanel
                  categories={courseCategories}
                  courses={courses as any}
                  onAdd={addCourseCategory}
                  onUpdate={updateCourseCategory}
                  onDelete={deleteCourseCategory}
                />
              )}

              <div className="admin-content-panel bg-[#011D46] rounded-2xl border border-slate-800">
              <AdminDashboard
                key={activeModule}
                hideShell
                initialTab={moduleToLegacyTab[activeModule]}
                courses={courses}
                digitalProducts={marketplaceProducts as any}
                serviceQuotes={serviceQuotes}
                services={services}
                onAddService={addService}
                onUpdateService={updateService}
                onDeleteService={deleteService}
                onToggleServiceActive={toggleServiceActive}
                feeConfig={feeConfig}
                onUpdateFeeConfig={setFeeConfig}
                kycSubmissions={kycSubmissions}
                onApproveKyc={approveKyc}
                onAddCourse={addCourse}
                onUpdateCourse={updateCourse}
                onAddProduct={addProduct}
                onUpdateProduct={updateProduct}
                onDeleteProduct={deleteProduct}
                siteContent={siteContent}
                onUpdateSiteContent={updateSiteContent}
                stores={stores}
                onDeleteStore={deleteStore}
                vendorApplications={vendorApplications}
                marketplaceOrders={marketplaceOrders}
                payoutRequests={payoutRequests}
                marketplaceConfig={marketplaceConfig}
                postPurchaseSubmissions={postPurchaseSubmissions}
                onDeleteSupportSubmission={deleteSupportSubmission}
                onApproveStore={approveStore}
                onSuspendStore={suspendStore}
                onApproveVendorApplication={approveVendorApplication}
                onRejectVendorApplication={rejectVendorApplication}
                onApprovePayout={approvePayout}
                onUpdateMarketplaceConfig={updateMarketplaceConfig}
                trainingCenters={trainingCenters}
                instructorCommissions={instructorCommissions}
                instructorStoragePurchases={instructorStoragePurchases}
                onAddInstructor={adminAddInstructor}
                onSuspendCourse={suspendInstructorCourse}
                onDeleteCourse={deleteInstructorCourse}
                onToggleFeatured={toggleCourseFeatured}
              />
              </div>
            </>
          )}
        </main>
      </div>

      {/* Robot IA Fortia flottant sur la page admin */}
      {!isSidebarOpen && <FloatingAiAssistant />}
    </div>
  );
}
