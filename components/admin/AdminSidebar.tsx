"use client";

import React from "react";
import {
  LayoutDashboard,
  BookOpen,
  ShoppingBag,
  Briefcase,
  Store,
  FileCheck,
  Mail,
  Headphones,
  Users,
  Settings,
  Globe,
  DollarSign,
  GraduationCap,
  X,
  Images,
  ShieldCheck,
  BadgeCheck,
  FileText,
  ShieldAlert,
  Database,
  Star,
  Search,
  ChevronRight,
} from "lucide-react";

export type AdminModuleKey =
  | "stats"
  | "users"
  | "formations"
  | "produits"
  | "services"
  | "campagnes"
  | "bannieres"
  | "boutiques"
  | "marketplace"
  | "support"
  | "assistance"
  | "formateurs"
  | "kyc"
  | "devis"
  | "frais"
  | "cms"
  | "blog"
  | "moderation"
  | "admins"
  | "reviews"
  | "demo"
  | "legal"
  | "protection";

interface AdminSidebarProps {
  activeModule: AdminModuleKey;
  onModuleChange: (module: AdminModuleKey) => void;
  isOpen: boolean;
  onClose: () => void;
  badges?: Partial<Record<AdminModuleKey, number>>;
  /** Affiche le module « Administrateurs » (réservé au superadministrateur). */
  allowAdmins?: boolean;
  /** Modules visibles pour ce profil (undefined = tous). */
  allowedModules?: AdminModuleKey[];
  /** Affiche le module Utilisateurs (gestion des comptes de la plateforme). */
  allowUsers?: boolean;
  allowLegal?: boolean;
  allowAssistance?: boolean;
}

const MODULES: {
  key: AdminModuleKey;
  label: string;
  icon: React.ElementType;
  color: string;
  activeBg: string;
}[] = [
  {
    key: "stats",
    label: "Vue d’ensemble",
    icon: LayoutDashboard,
    color: "text-[#D69E25]",
    activeBg: "bg-[#D69E25] text-[#021231]",
  },
  {
    key: "users",
    label: "Utilisateurs",
    icon: Users,
    color: "text-sky-400",
    activeBg: "bg-sky-500 text-white",
  },
  {
    key: "formations",
    label: "Formations",
    icon: BookOpen,
    color: "text-blue-400",
    activeBg: "bg-blue-500 text-white",
  },
  {
    key: "protection",
    label: "Fortia Protection",
    icon: ShieldCheck,
    color: "text-emerald-400",
    activeBg: "bg-emerald-500 text-white",
  },
  {
    key: "produits",
    label: "Produits Numériques",
    icon: ShoppingBag,
    color: "text-emerald-400",
    activeBg: "bg-emerald-500 text-white",
  },
  {
    key: "services",
    label: "Services Agence",
    icon: Briefcase,
    color: "text-purple-400",
    activeBg: "bg-purple-500 text-white",
  },
  {
    key: "campagnes", label: "Campagnes & Événements", icon: Images,
    color: "text-amber-400", activeBg: "bg-amber-400 text-slate-950",
  },
  {
    // MODULE INDÉPENDANT : bandeau animé du site (images R2, animation,
    // bouton + lien interne/externe, durée d'affichage).
    key: "bannieres",
    label: "Bannières du Site",
    icon: Images,
    color: "text-[#D69E25]",
    activeBg: "bg-[#D69E25] text-[#021231]",
  },
  {
    key: "boutiques",
    label: "Historique boutiques",
    icon: BadgeCheck,
    color: "text-orange-400",
    activeBg: "bg-orange-500 text-white",
  },
  {
    key: "marketplace",
    label: "Boutiques et finances",
    icon: Store,
    color: "text-orange-400",
    activeBg: "bg-orange-500 text-white",
  },
  {
    key: "assistance",
    label: "Assistance clientèle",
    icon: Headphones,
    color: "text-indigo-400",
    activeBg: "bg-indigo-500 text-white",
  },
  {
    key: "support",
    label: "Support Post-Achat",
    icon: Mail,
    color: "text-indigo-400",
    activeBg: "bg-indigo-500 text-white",
  },
  {
    key: "formateurs",
    label: "Centres et formateurs",
    icon: GraduationCap,
    color: "text-amber-400",
    activeBg: "bg-amber-500 text-white",
  },
  {
    key: "kyc",
    label: "Vérification professionnelle",
    icon: FileCheck,
    color: "text-emerald-400",
    activeBg: "bg-emerald-500 text-white",
  },
  {
    key: "devis",
    label: "Demandes de Devis",
    icon: DollarSign,
    color: "text-yellow-400",
    activeBg: "bg-yellow-500 text-white",
  },
  {
    key: "frais",
    label: "Tarifs KYC",
    icon: Settings,
    color: "text-rose-400",
    activeBg: "bg-rose-500 text-white",
  },
  {
    key: "legal", label: "Documents juridiques", icon: FileText, color: "text-amber-400", activeBg: "bg-amber-400 text-slate-950",
  },
  {
    key: "cms",
    label: "Contenu du Site (CMS)",
    icon: Globe,
    color: "text-cyan-400",
    activeBg: "bg-cyan-500 text-white",
  },
  {
    // Module éditorial indépendant : publier des articles (image facultative,
    // style et couleur de vignette au choix).
    key: "blog",
    label: "Blog & Articles",
    icon: FileText,
    color: "text-amber-300",
    activeBg: "bg-amber-500 text-[#021231]",
  },
  {
    // Modération : contenus suspendus (formations & produits), fonds gelés,
    // demandes d'examen et rétablissement.
    key: "moderation",
    label: "Modération",
    icon: ShieldAlert,
    color: "text-red-400",
    activeBg: "bg-red-500 text-white",
  },
  {
    // Avis & signalements : modération des avis vérifiés (extraits figés).
    // (c'est lui qui crée les admins et définit leur mot de passe unique).
    key: "reviews",
    label: "Avis & Signalements",
    icon: Star,
    color: "text-amber-400",
    activeBg: "bg-amber-500 text-white",
  },
  {
    // Comptes administrateurs : superadministrateur uniquement.
    key: "admins",
    label: "Administrateurs",
    icon: ShieldCheck,
    color: "text-[#D69E25]",
    activeBg: "bg-[#D69E25] text-[#021231]",
  },
  {
    // Données de démonstration : comptage réel et suppression complète du seed.
    key: "demo",
    label: "Données de démonstration",
    icon: Database,
    color: "text-sky-400",
    activeBg: "bg-sky-500 text-white",
  },
];

const GROUPS: { label: string; keys: AdminModuleKey[] }[] = [
  { label: "Pilotage", keys: ["stats", "kyc", "users"] },
  { label: "Activités professionnelles", keys: ["marketplace", "formateurs", "formations", "produits", "services", "frais", "boutiques"] },
  { label: "Confiance et assistance", keys: ["assistance", "protection", "support", "devis", "reviews", "moderation"] },
  { label: "Communication", keys: ["campagnes", "bannieres", "cms", "blog"] },
  { label: "Administration", keys: ["legal", "admins", "demo"] },
];

export function AdminSidebar({ activeModule, onModuleChange, isOpen, onClose, badges = {}, allowAdmins = false, allowedModules, allowUsers = true, allowLegal = false, allowAssistance = false }: AdminSidebarProps) {
  const [query, setQuery] = React.useState("");
  const searchRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (!isOpen) return;
    searchRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab") {
        const drawer = document.getElementById("admin-navigation");
        const controls = drawer?.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled])");
        if (!controls?.length) return;
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && (document.activeElement === first || !drawer?.contains(document.activeElement))) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !drawer?.contains(document.activeElement))) {
          event.preventDefault(); first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const visible = MODULES.filter(mod =>
    (mod.key !== "admins" || allowAdmins) &&
    ((mod.key !== "users" && mod.key !== "boutiques") || allowUsers) &&
    (mod.key !== "legal" || allowLegal) &&
    (mod.key !== "assistance" || allowAssistance) &&
    (!allowedModules || allowedModules.includes(mod.key)) &&
    normalize(mod.label).includes(normalize(query.trim()))
  );

  return (
    <>
      {isOpen && <button type="button" aria-label="Fermer le menu" className="admin-drawer-backdrop lg:hidden" onClick={onClose} />}
      <aside id="admin-navigation" aria-label="Navigation administration" className={`admin-drawer ${isOpen ? "admin-drawer-open" : ""}`}>
        <div className="admin-drawer-content">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="admin-eyebrow">ESPACE ADMIN</p>
              <h2 className="text-lg font-black">Centre de gestion</h2>
            </div>
            <button type="button" aria-label="Fermer la navigation" onClick={onClose} className="admin-icon-btn admin-mobile-nav-only"><X className="w-5 h-5" /></button>
          </div>
          <div className="admin-nav-search">
            <Search className="w-4 h-4 shrink-0" />
            <input ref={searchRef} type="search" aria-label="Rechercher un module" placeholder="Rechercher un module" value={query} onChange={e => setQuery(e.target.value)} />
          </div>
          <nav aria-label="Modules d’administration" className="space-y-4">
            {GROUPS.map(group => {
              const mods = group.keys.map(key => visible.find(m => m.key === key)).filter((m): m is typeof MODULES[number] => !!m);
              if (!mods.length) return null;
              return <section key={group.label} className="space-y-1">
                <h3 className="admin-nav-label">{group.label}</h3>
                {mods.map(mod => {
                  const Icon = mod.icon;
                  const current = activeModule === mod.key;
                  const badge = badges[mod.key] || 0;
                  return (
                    <button type="button" key={mod.key} aria-current={current ? "page" : undefined}
                      onClick={() => { onModuleChange(mod.key); setQuery(""); onClose(); }}
                      className={`admin-nav-item ${current ? "admin-nav-active" : ""}`}>
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="flex-1 text-left leading-snug">{mod.label}</span>
                      {badge > 0 ? <span className="admin-nav-badge">{badge > 99 ? "99+" : badge}</span> : current ? <ChevronRight className="w-4 h-4 shrink-0" /> : null}
                    </button>
                  );
                })}
              </section>;
            })}
            {!visible.length && <p className="admin-nav-label">Aucun module trouvé.</p>}
          </nav>
          <div className="admin-drawer-footer"><span className="admin-eyebrow">FORTIA HUB</span><span>Administration sécurisée</span></div>
        </div>
      </aside>
    </>
  );
}
