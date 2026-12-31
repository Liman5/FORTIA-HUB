"use client";

import React, { useEffect, useState } from "react";
import { useTheme } from "@/lib/store/ThemeProvider";
import { Logo } from "@/components/Logo";
import { Bell, Sun, Moon, LogOut, ShieldCheck, Clock, Menu } from "lucide-react";
import { AppNotification } from "@/lib/types";

interface AdminHeaderProps {
  notifications?: AppNotification[];
  onMarkAllNotificationsAsRead?: () => void;
  onOpenNotifications?: () => void;
  onLogout?: () => void;
  onOpenMenu?: () => void;
  menuOpen?: boolean;
}

export function AdminHeader({
  notifications = [],
  onMarkAllNotificationsAsRead,
  onOpenNotifications,
  onLogout,
  onOpenMenu,
  menuOpen = false,
}: AdminHeaderProps) {
  const { isDarkMode, toggleTheme } = useTheme();
  // ⚠️ Hydratation : aucune heure n'est produite pendant le rendu serveur ni
  // au premier rendu client. `now` reste `null` jusqu'au montage, ce qui rend
  // le HTML serveur et le premier rendu client IDENTIQUES (sinon React signale
  // « Hydration failed » car l'heure change entre les deux).
  const [now, setNow] = useState<Date | null>(null);
  const [isNotifOpen, setIsNotifOpen] = useState(false);

  // Horloge temps réel (démarrée APRÈS le montage)
  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const dateStr = now
    ? now.toLocaleDateString("fr-FR", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";
  const timeStr = now
    ? now.toLocaleTimeString("fr-FR", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "--:--:--";

  // Fermer au clic extérieur
  useEffect(() => {
    if (!isNotifOpen) return;
    const handler = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest(".admin-notif-container")) setIsNotifOpen(false);
    };
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, [isNotifOpen]);

  return (
    <header className="admin-header-protected admin-topbar">
      <div className="admin-topbar-inner">
        {/* Logo + badge admin */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button type="button" id="admin-menu-trigger" aria-label="Ouvrir la navigation" aria-expanded={menuOpen} aria-controls="admin-navigation" onClick={onOpenMenu} className="admin-icon-btn admin-mobile-nav-only">
            <Menu className="w-5 h-5" />
          </button>
          <Logo variant="light" size="md" className="!px-0 [&_.fortia-logo-sub]:hidden sm:[&_.fortia-logo-sub]:flex admin-brand" />
          <span className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 bg-[#D69E25]/15 border border-[#D69E25]/40 rounded-lg">
            <ShieldCheck className="w-3.5 h-3.5 text-[#D69E25]" />
            <span className="text-[10px] font-black text-[#D69E25] uppercase tracking-wider">Admin</span>
          </span>
        </div>

        {/* Horloge temps réel (desktop) */}
        <div className="hidden xl:flex items-center gap-2 px-3 py-1.5 bg-[#011D46]/80 border border-[#D69E25]/30 rounded-xl">

          <div className="text-left leading-tight">
            <p className="text-[11px] font-black text-white tabular-nums">
              <Clock className="inline w-3 h-3 text-[#D69E25] mr-1" />
              {timeStr}
            </p>
            <p className="text-[9px] text-slate-400 capitalize">{dateStr}</p>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center shrink-0 gap-1 sm:gap-2">
          {/* Horloge mobile compacte */}
          <div className="hidden md:block xl:hidden px-2 py-1 bg-[#011D46]/80 border border-[#D69E25]/30 rounded-lg">
            <span className="text-[11px] font-black text-white tabular-nums">
              {now
                ? now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
                : "--:--"}
            </span>
          </div>

          {/* Notifications */}
          <div className="admin-notif-container relative">
            <button
              onClick={() => setIsNotifOpen(!isNotifOpen)}
              className="admin-icon-btn"
              title="Notifications" aria-label="Notifications" aria-expanded={isNotifOpen}
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[9px] font-black rounded-full w-4 h-4 flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>
            {isNotifOpen && (
              <div className="admin-notif-popover bg-[#021231] border border-[#D69E25]/40 rounded-2xl overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 bg-[#011D46] border-b border-[#D69E25]/30">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-[#D69E25]" />
                    <span className="text-xs font-black text-white">Notifications admin</span>
                  </div>
                  {unreadCount > 0 && (
                    <button
                      onClick={() => onMarkAllNotificationsAsRead?.()}
                      className="text-[9px] font-bold text-[#D69E25] hover:underline"
                    >
                      Tout marquer lu
                    </button>
                  )}
                </div>
                <div className="max-h-[300px] overflow-y-auto">
                  {notifications.length === 0 ? (
                    <p className="text-center py-8 text-xs text-slate-500 italic">Aucune notification</p>
                  ) : (
                    notifications.slice(0, 5).map((n) => (
                      <div
                        key={n.id}
                        className={`px-4 py-3 border-b border-white/5 hover:bg-white/5 transition ${!n.read ? "bg-[#D69E25]/5" : ""}`}
                      >
                        <h4 className={`text-xs font-bold ${!n.read ? "text-white" : "text-slate-300"}`}>{n.title}</h4>
                        <p className="text-[10px] text-slate-400 line-clamp-2 mt-0.5">{n.message}</p>
                        <span className="text-[9px] text-slate-500 block mt-1">{n.date}</span>
                      </div>
                    ))
                  )}
                </div>
                {onOpenNotifications && (
                  <button
                    onClick={() => {
                      setIsNotifOpen(false);
                      onOpenNotifications();
                    }}
                    className="w-full px-4 py-2.5 bg-[#011D46] border-t border-[#D69E25]/30 text-[#D69E25] text-[10px] font-black hover:bg-[#D69E25]/10 transition"
                  >
                    Voir toutes les notifications →
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Mode nuit / jour */}
          <button
            onClick={toggleTheme}
            className="admin-icon-btn"
            title={isDarkMode ? "Mode Jour" : "Mode Nuit"} aria-label={isDarkMode ? "Mode Jour" : "Mode Nuit"}
          >
            {isDarkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Déconnexion */}
          <button
            onClick={onLogout}
            className="admin-icon-btn admin-logout flex items-center gap-1.5 sm:px-3"
            title="Se déconnecter" aria-label="Se déconnecter"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline text-[10px] font-black">Déconnexion</span>
          </button>
        </div>
      </div>
    </header>
  );
}