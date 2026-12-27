"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Award, Bell, BookOpen, BriefcaseBusiness, Building2, ChevronRight, Download, GraduationCap, Headphones, Info, LogIn, RefreshCw, Settings, ShoppingBag, User, X } from "lucide-react";
import { usePwaInstall, promptInstall, getInstallDiagnostics } from "@/lib/pwa/pwaStore";
import { APP_VERSION } from "@/lib/appInfo";
import { applyUpdate, checkForUpdate } from "@/lib/services/appVersion";
import styles from "../explore/Explore.module.css";

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  isUserLoggedIn?: boolean;
  onOpenAuthModal?: (mode: "login" | "signup") => void;
}

const discover = [
  { href: "/academy", label: "Formations", icon: GraduationCap },
  { href: "/marketplace", label: "Boutique numérique", icon: ShoppingBag },
  { href: "/services", label: "Services", icon: BriefcaseBusiness },
  { href: "/enterprises", label: "Entreprises", icon: Building2 },
];
const resources = [
  { href: "/blog", label: "Blog et actualités", icon: BookOpen },
  { href: "/verifier", label: "Vérifier une attestation", icon: Award },
  { href: "/ai-assistant", label: "Assistance IA", icon: Headphones },
  { href: "/about", label: "À propos de Fortia Hub", icon: Info },
];
const account = [
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/settings", label: "Paramètres", icon: Settings },
];

export function Sidebar({ isOpen, onClose, isUserLoggedIn, onOpenAuthModal }: SidebarProps) {
  const pathname = usePathname();
  const { isInstalled, isIOS } = usePwaInstall();
  const dialog = useRef<HTMLDialogElement>(null);
  const [notice, setNotice] = useState("");
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (isOpen && !el.open) el.showModal();
    if (!isOpen && el.open) el.close();
    if (!isOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [isOpen]);

  async function install() {
    setNotice("");
    if (await promptInstall()) return;
    if (isIOS) {
      setNotice("Dans Safari, touchez Partager puis « Sur l’écran d’accueil ».");
      return;
    }
    const diag = await getInstallDiagnostics();
    setNotice(diag.standalone ? "Fortia Hub est déjà installé." :
      !diag.secureContext ? "Ouvrez le site en HTTPS pour installer l’application." :
      !diag.swSupported ? "Utilisez Chrome ou Edge pour installer l’application." :
      !diag.swRegistered ? "Rechargez la page puis réessayez." :
      "Ouvrez le menu du navigateur et choisissez « Installer Fortia Hub ».");
  }

  async function update() {
    setUpdating(true);
    setNotice("");
    try {
      if (await checkForUpdate()) {
        setNotice("Mise à jour en cours…");
        await applyUpdate();
      } else setNotice("Aucune mise à jour disponible pour le moment.");
    } catch {
      setNotice("La mise à jour n’a pas pu être vérifiée. Réessayez plus tard.");
    } finally {
      setUpdating(false);
    }
  }

  return (
    <dialog id="fortia-side-menu" ref={dialog} className={styles.drawer} aria-labelledby="fortia-menu-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={styles.drawerInner}>
        <header className={styles.drawerHead}>
          <div><span className={styles.eyebrow}>Fortia Hub</span><h2 id="fortia-menu-title">Menu</h2></div>
          <button type="button" autoFocus className={styles.iconButton} onClick={onClose} aria-label="Fermer le menu"><X size={21} /></button>
        </header>
        <div className={styles.drawerNav}>
          <div className={styles.drawerAccount}>
            {isUserLoggedIn ? (
              <Link href="/member" onClick={onClose} className={styles.navLink}><User size={19} /><span>Mon compte<small>Bibliothèque, achats et espaces pro</small></span><ChevronRight size={17} /></Link>
            ) : (
              <>
                <button type="button" className={styles.primary} onClick={() => { onClose(); onOpenAuthModal?.("login"); }}><LogIn size={17} /> Connexion</button>
                <button type="button" className={styles.secondary} onClick={() => { onClose(); onOpenAuthModal?.("signup"); }}>S’inscrire</button>
              </>
            )}
          </div>
          <nav aria-label="Menu Fortia Hub">
            {[{ title: "Explorer", links: discover }, { title: "Ressources", links: resources },
              ...(isUserLoggedIn ? [{ title: "Mon espace", links: account }] : [])].map((group) => (
              <section className={styles.navGroup} key={group.title}>
                <h3>{group.title}</h3>
                {group.links.map(({ href, label, icon: Icon }) => {
                  const active = pathname === href || pathname?.startsWith(href + "/");
                  return <Link key={href} href={href} onClick={onClose} className={styles.navLink} aria-current={active ? "page" : undefined}>
                    <Icon size={18} aria-hidden="true" /><span>{label}</span><ChevronRight size={16} aria-hidden="true" />
                  </Link>;
                })}
              </section>
            ))}
          </nav>
        </div>
        <footer className={styles.drawerFoot}>
          <div className={styles.footActions}>
            {!isInstalled && <button type="button" className={styles.secondary} onClick={install}><Download size={16} /> Installer la PWA</button>}
            <button type="button" className={styles.secondary} disabled={updating} onClick={update}><RefreshCw size={15} /> {updating ? "Vérification…" : "Mettre à jour"}</button>
          </div>
          {notice && <p className={styles.drawerNotice} role="status">{notice}</p>}
          <small>Fortia Hub · v{APP_VERSION}</small>
        </footer>
      </div>
    </dialog>
  );
}
