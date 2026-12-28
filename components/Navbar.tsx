"use client";

import React, { useMemo, useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "@/lib/store/ThemeProvider";
import styles from "./layout/FortiaNavigation.module.css";
import noticeStyles from "./NotificationCenter.module.css";
import { isUnreadPersonal, orderNotifications, formatNotificationDate, notificationBadge } from "@/lib/data/notificationInbox";
import { FloatingAiAssistant } from "./FloatingAiAssistant";
import { HeaderSeason } from "./campaign/Runtime";
import { AppNotification } from "../types";
import {
  Search,
  Bell,
  Sun,
  Moon,
  LogIn,
  UserPlus,
  LogOut,
  X,
  CheckCircle2,
  MessageCircle,
  AlertTriangle,
  ChevronRight,
  BriefcaseBusiness,
  Menu,
  RefreshCw,
} from "lucide-react";

interface NavbarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  isAdmin: boolean;
  setIsAdmin: (admin: boolean) => void;
  /** Ouvre le modal de recherche globale (formations, produits, services…). */
  onOpenSearch?: () => void;
  /** Texte de recherche saisi dans l'en-tête (le modal n'affiche que les résultats). */
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  isUserLoggedIn?: boolean;
  userEmail?: string;
  userName?: string;
  onLogout?: () => void;
  notifications?: AppNotification[];
  onMarkNotificationAsRead?: (id: string) => void;
  onMarkAllNotificationsAsRead?: () => void;
  onDeleteNotification?: (id: string) => void;
  siteContent?: any;
  onOpenSidebar?: () => void;
  isLandingPage?: boolean;
  /** Masque la recherche globale de l'en-tête (pages dédiées : /member, /services). */
  hideSearch?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  isAdmin,
  setIsAdmin,
  onOpenSearch,
  searchQuery,
  setSearchQuery,
  isUserLoggedIn,
  userEmail,
  userName,
  onLogout,
  notifications = [],
  siteContent,
  onOpenSidebar,
  isLandingPage,
  hideSearch,
}) => {
  const { isDarkMode, toggleTheme } = useTheme();
  const pathname=usePathname();
  const refreshAllowed=!(pathname&&/^\/(login|register|forgot-password|reset-password|payments|instructor\/studio)(\/|$)/.test(pathname));
  const editedForm=useRef(false);
  useEffect(()=>{
    editedForm.current=false;
    if(!refreshAllowed)return;
    const changed=(event:Event)=>{
      const field=event.target;
      if(!(field instanceof HTMLElement)||field.closest("#app-header"))return;
      if(field.closest("form")||field.isContentEditable||field instanceof HTMLTextAreaElement||field instanceof HTMLInputElement&&["text","email","tel","number","url","password","file","date"].includes(field.type))editedForm.current=true;
    };
    document.addEventListener("input",changed,true);document.addEventListener("change",changed,true);
    return ()=>{document.removeEventListener("input",changed,true);document.removeEventListener("change",changed,true);};
  },[pathname,refreshAllowed]);
  function reloadCurrentPage(){
    if(editedForm.current&&!window.confirm("Actualiser cette page ? Les modifications non enregistrées peuvent être perdues."))return;
    window.location.reload();
  }

  const [mounted, setMounted] = useState(false);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [notificationTop,setNotificationTop]=useState(64);
  const trigger=useRef<HTMLButtonElement>(null);
  const closeButton=useRef<HTMLButtonElement>(null);

  /** Saisie dans l'en-tête : alimente le store et ouvre le modal de résultats. */
  const handleSearchInput = (value: string) => {
    setSearchQuery(value);
    onOpenSearch?.();
  };

  useEffect(() => {
    setMounted(true);
  }, []);

  const unreadNotificationsCount=useMemo(()=>notifications.filter(isUnreadPersonal).length,[notifications]);
  const recentNotifications=useMemo(()=>orderNotifications(notifications).slice(0,5),[notifications]);
  function closeNotifications(restoreFocus=false){
    setIsNotifOpen(false);
    if(restoreFocus)trigger.current?.focus();
  }
  function positionNotifications(){
    const bottom=trigger.current?.getBoundingClientRect().bottom??56;
    setNotificationTop(Math.max(8,Math.round(bottom+8)));
  }
  useEffect(()=>{
    if(!isNotifOpen)return;
    positionNotifications();closeButton.current?.focus();
    const outside=(event:MouseEvent)=>{if(event.target instanceof Element&&!event.target.closest(".notif-popup-container"))setIsNotifOpen(false);};
    const escape=(event:KeyboardEvent)=>{if(event.key==="Escape"){event.preventDefault();setIsNotifOpen(false);trigger.current?.focus();}};
    document.addEventListener("click",outside);document.addEventListener("keydown",escape);
    window.addEventListener("resize",positionNotifications);window.addEventListener("scroll",positionNotifications,{passive:true});
    return ()=>{document.removeEventListener("click",outside);document.removeEventListener("keydown",escape);window.removeEventListener("resize",positionNotifications);window.removeEventListener("scroll",positionNotifications);};
  },[isNotifOpen]);

  const announcementBanner = siteContent?.topAnnouncementBanner;

  return (
    <>
      {announcementBanner && (
        <div className="bg-gradient-to-r from-[#D69E25] via-amber-400 to-[#AB6F10] text-[#021231] py-1.5 px-4 text-center text-xs font-black tracking-wide shadow-md flex items-center justify-center gap-2">
          <span>{announcementBanner}</span>
        </div>
      )}

      <header id="app-header" className={styles.header}>
        <HeaderSeason />
        <div className={styles.headerRow}>
          <Link href="/" className={styles.brand} aria-label="Accueil FORTIA HUB">
            <img src="/pwa-96x96.png" alt="" width={36} height={36} />
            <span><strong>FORTIA <b>HUB</b></strong><small>Apprendre. Bâtir. Réussir.</small></span>
          </Link>

          {!isLandingPage && !hideSearch && (
            <div className={styles.desktopSearch}>
              <div className={styles.searchField}>
                <Search size={17} aria-hidden="true" />
                <input
                  id="app-search-input"
                  type="search"
                  value={searchQuery}
                  onChange={(event) => handleSearchInput(event.target.value)}
                  onFocus={() => onOpenSearch?.()}
                  placeholder="Rechercher une formation, un produit ou un service"
                  aria-label="Rechercher une formation, un produit ou un service"
                  autoComplete="off"
                />
                {searchQuery && <button type="button" onClick={() => setSearchQuery("")} aria-label="Effacer la recherche"><X size={15} aria-hidden="true" /></button>}
              </div>
            </div>
          )}

          <div className={styles.headerActions}>
            {!isLandingPage && <Link href="/services" className={styles.utility + " " + styles.desktopServices} prefetch={false}><BriefcaseBusiness size={16} aria-hidden="true" /> Services</Link>}
            {!isLandingPage && <FloatingAiAssistant presentation="header" />}
            {!isLandingPage && <div className="notif-popup-container relative">
              <button ref={trigger} type="button" onClick={()=>{positionNotifications();setIsNotifOpen(!isNotifOpen);}}
                className={styles.utility} aria-label={unreadNotificationsCount?"Notifications, "+unreadNotificationsCount+" non lues":"Notifications"} aria-expanded={isNotifOpen} aria-controls={isNotifOpen?"fortia-notification-preview":undefined} title="Notifications">
                <Bell size={19} aria-hidden="true"/>
                {unreadNotificationsCount>0&&<span className={noticeStyles.badge} aria-hidden="true">{notificationBadge(unreadNotificationsCount)}</span>}
              </button>
              {mounted&&isNotifOpen&&createPortal(
                <div className={"notif-popup-container "+noticeStyles.trayWrap} style={{top:notificationTop,"--notice-top":notificationTop+"px"} as React.CSSProperties}>
                  <section id="fortia-notification-preview" aria-label="Notifications récentes" className={noticeStyles.tray}>
                    <header className={noticeStyles.trayHeader}><span><strong>Notifications</strong><small>{unreadNotificationsCount?unreadNotificationsCount+" non lues":"Vous êtes à jour."}</small></span>
                      <button ref={closeButton} type="button" aria-label="Fermer les notifications" onClick={()=>closeNotifications(true)}><X size={20} aria-hidden="true"/></button>
                    </header>
                    <div className={noticeStyles.trayList}>
                      {recentNotifications.length===0?<div className={noticeStyles.empty}><Bell size={25} aria-hidden="true"/><strong>Aucune notification</strong><p>Vos nouvelles alertes apparaîtront ici.</p></div>:recentNotifications.map(n=>{
                        const unread=isUnreadPersonal(n),isMessage=n.linkTab?.startsWith("messages:");
                        const Icon=isMessage?MessageCircle:n.type==="success"?CheckCircle2:n.type==="warning"?AlertTriangle:Bell;
                        const tab=n.linkTab, known=["home","academy","marketplace","vendor","instructor","services","member","library","settings","cart","notifications","admin","blog","enterprises"].includes(tab||"");
                        const target=isMessage?"/messages?c="+encodeURIComponent((tab||"").slice(9)):undefined;
                        const body=<><span className={noticeStyles.itemIcon} data-type={isMessage?"message":n.type}><Icon size={19} aria-hidden="true"/></span>
                          <span><strong>{n.title}</strong><span className={noticeStyles.previewMessage}>{n.message}</span><time dateTime={Number.isFinite(Date.parse(n.date))?n.date:undefined}>{formatNotificationDate(n.date)}</time></span>
                          {unread&&<span role="img" aria-label="Non lue" className={noticeStyles.unreadDot}/>}</>;
                        return target?<Link key={n.id} className={noticeStyles.preview} data-unread={unread} href={target} onClick={()=>closeNotifications()}>{body}</Link>:
                          <button key={n.id} type="button" className={noticeStyles.preview} data-unread={unread} onClick={()=>{closeNotifications();setActiveTab(known?tab!:"notifications");}}>{body}</button>;
                      })}
                    </div>
                    <Link href="/notifications" className={noticeStyles.trayFooter} onClick={()=>closeNotifications()}>Voir toutes les notifications <ChevronRight size={17} aria-hidden="true"/></Link>
                  </section>
                </div>,document.body)}
            </div>}

            {!isLandingPage&&refreshAllowed&&<button type="button" onClick={reloadCurrentPage} className={styles.mobileRefresh} title="Actualiser la page actuelle" aria-label="Actualiser la page actuelle"><RefreshCw size={19} aria-hidden="true"/><span>Actualiser</span></button>}

            {/* Theme Toggle */}
            <button
              onClick={toggleTheme}
              className={styles.utility}
              aria-label={isDarkMode ? "Activer le mode clair" : "Activer le mode sombre"}
              title={isDarkMode ? "Mode Jour" : "Mode Nuit"}
            >
              {isDarkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Auth / Profile — rendu uniquement après hydratation */}
            {!mounted ? null : isUserLoggedIn ? (
              <button
                onClick={onLogout}
                title="Se Déconnecter"
                className={styles.utility}
                aria-label="Se déconnecter"
              >
                <LogOut className="w-4 h-4" />
              </button>
            ) : (
              (
                <div className="hidden sm:flex items-center gap-1.5">
                  <Link
                    href="/login"
                    className={styles.utility + " text-xs font-semibold"}
                    title="Se connecter"
                  >
                    <LogIn className="w-3.5 h-3.5 text-[#D69E25]" />
                    <span>Connexion</span>
                  </Link>
                  <Link
                    href="/register"
                    className={styles.utility + " text-xs font-semibold"}
                    title="Créer un compte"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span className="hidden md:inline ml-1">S'inscrire</span>
                  </Link>
                </div>
              )
            )}

            {!isLandingPage && (
              <button type="button" onClick={onOpenSidebar} className={styles.utility + " sidebar-menu-btn"} title="Menu" aria-label="Ouvrir le menu">
                <Menu size={20} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {!isLandingPage && !hideSearch && (
          <div className={styles.mobileSearch}>
            <div className={styles.searchField}>
              <Search size={17} aria-hidden="true" />
              <input
                id="app-search-input-mobile"
                type="search"
                value={searchQuery}
                onChange={(event) => handleSearchInput(event.target.value)}
                onFocus={() => onOpenSearch?.()}
                placeholder="Formation, produit, service…"
                aria-label="Rechercher une formation, un produit ou un service"
                enterKeyHint="search"
                autoComplete="off"
              />
              {searchQuery && <button type="button" onClick={() => setSearchQuery("")} aria-label="Effacer la recherche"><X size={15} aria-hidden="true" /></button>}
            </div>
          </div>
        )}
      </header>
    </>
  );
};