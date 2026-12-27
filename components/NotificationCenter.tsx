"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell, BellRing, CheckCheck, ChevronRight, MessageCircle, Trash2 } from "lucide-react";
import type { AppNotification } from "../types";
import { getNotificationPermission, requestNotificationPermission } from "@/lib/services/appNotifications";
import { connectPushDevice } from "@/lib/services/pushDevice";
import { nativePermissionEvent } from "@/lib/services/nativePush";
import styles from "./NotificationCenter.module.css";

const notificationDate = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
});

function formatDate(date: string) {
  const value = Date.parse(date);
  return Number.isFinite(value) ? notificationDate.format(value) : date;
}

interface NotificationCenterProps {
  notifications: AppNotification[];
  onMarkAsRead: (id: string) => void;
  onMarkAllAsRead: () => void;
  onDeleteNotification: (id: string) => void;
  onNavigateTab: (tab: string) => void;
  actionError?: string;
}

export function NotificationCenter({ notifications, onMarkAsRead, onMarkAllAsRead, onDeleteNotification, onNavigateTab, actionError }: NotificationCenterProps) {
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [limit, setLimit] = useState(12);
  const [permission, setPermission] = useState<ReturnType<typeof getNotificationPermission> | null>(null);
  const [action, setAction] = useState<"enable" | "test" | null>(null);
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    const update = () => setPermission(getNotificationPermission());
    update();
    window.addEventListener("focus", update);
    window.addEventListener(nativePermissionEvent, update);
    return () => { window.removeEventListener("focus", update); window.removeEventListener(nativePermissionEvent, update); };
  }, []);
  const unread = notifications.filter((item) => item.isGlobal === false && !item.read);
  const visible = filter === "unread" ? unread : notifications;

  async function enable() {
    setAction("enable");
    setFeedback("");
    try {
      const result = await requestNotificationPermission();
      setPermission(getNotificationPermission());
      if (result !== "granted") {
        setFeedback("Autorisez les notifications dans les réglages du navigateur ou du téléphone.");
      } else {
        setFeedback(await connectPushDevice()
          ? "Cet appareil est connecté. Vous pouvez maintenant envoyer un test."
          : "Autorisation accordée, mais la connexion push a échoué. Réessayez avec une connexion active.");
      }
    } finally {
      setAction(null);
    }
  }

  async function test() {
    setAction("test");
    setFeedback("");
    try {
      const response = await fetch("/api/push/test", { method: "POST" });
      const result = await response.json().catch(() => null);
      setFeedback(!response.ok ? result?.error || "Test indisponible." : result?.accepted
        ? "Test transmis. Vérifiez la notification dans le volet du téléphone."
        : "Aucun envoi accepté. Reconnectez l’appareil, puis réessayez.");
    } catch {
      setFeedback("Test indisponible. Vérifiez votre connexion.");
    } finally {
      setAction(null);
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 pb-12 pt-6 sm:px-6 sm:pt-9">
      <header className={styles.hero + " rounded-3xl p-5 sm:p-7"}>
        <p className="text-xs font-extrabold uppercase tracking-widest text-[#efc46d]">Votre compte</p>
        <h1 className="mt-1 flex items-center gap-3 text-2xl font-black sm:text-3xl"><Bell aria-hidden="true" className="size-6 text-[#efc46d]" /> Notifications</h1>
        <p className={styles.subtitle + " mt-2 text-sm"}>Messages, commandes et actualités, au même endroit.</p>
      </header>
      <section aria-labelledby="notification-device-title" className="rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 sm:p-5">
        <div className="flex items-start gap-3">
          <BellRing aria-hidden="true" className="mt-1 size-5 shrink-0 text-amber-800" />
          <div>
            <h2 id="notification-device-title" className="font-extrabold">Alertes sur cet appareil</h2>
            <p className="mt-1 text-sm text-slate-600">
              {permission === "denied" ? "Les notifications sont bloquées. Autorisez-les dans les réglages du navigateur ou du téléphone."
                : permission === "unsupported" ? "Ce navigateur ne propose pas les alertes. Sur iPhone, ouvrez Fortia Hub depuis l’écran d’accueil."
                : "Recevez les nouveaux messages même quand Fortia Hub n’est pas ouvert, si votre appareil autorise les notifications."}
            </p>
          </div>
        </div>
        {permission && permission !== "denied" && permission !== "unsupported" && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={!!action} onClick={enable} className="min-h-11 rounded-xl bg-[#e7bb63] px-4 text-sm font-bold text-slate-950 disabled:opacity-50">
              {action === "enable" ? "Connexion…" : permission === "granted" ? "Reconnecter cet appareil" : "Autoriser les alertes"}
            </button>
            {permission === "granted" && <button type="button" disabled={!!action} onClick={test} className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-bold disabled:opacity-50">{action === "test" ? "Envoi…" : "Envoyer un test"}</button>}
          </div>
        )}
        <p aria-live="polite" className={feedback ? "mt-2 text-sm font-semibold text-slate-700" : "sr-only"}>{feedback}</p>
      </section>
      <section aria-label="Historique">
        {actionError && <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-900">{actionError}</p>}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button type="button" aria-pressed={filter === "all"} onClick={() => { setFilter("all"); setLimit(12); }} className={styles.filter + " min-h-11 rounded-full border px-4 text-sm font-semibold"}>Toutes</button>
          <button type="button" aria-pressed={filter === "unread"} onClick={() => { setFilter("unread"); setLimit(12); }} className={styles.filter + " min-h-11 rounded-full border px-4 text-sm font-semibold"}>Non lues ({unread.length})</button>
          {!!unread.length && <button type="button" onClick={onMarkAllAsRead} className="ml-auto min-h-11 px-2 text-sm font-bold text-slate-700 hover:underline">Tout marquer comme lu</button>}
        </div>
        {visible.length === 0 ? <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm font-semibold text-slate-600">{filter === "unread" ? "Vous êtes à jour." : "Aucune notification pour le moment."}</p> : (
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900">
            {visible.slice(0, limit).map((item) => {
              const link = item.linkTab || "";
              const isMessage = link.startsWith("messages:");
              const personal = item.isGlobal === false;
              return <li key={item.id} className={"flex items-start gap-3 p-4 " + (!item.read ? "bg-amber-50/70" : "")}>
                {isMessage ? <MessageCircle aria-hidden="true" className="mt-1 size-5 shrink-0 text-amber-800" /> : <Bell aria-hidden="true" className="mt-1 size-5 shrink-0 text-slate-500" />}
                <div className="min-w-0 flex-1">
                  <h3 className="break-words text-sm font-extrabold">{item.title}</h3>
                  <p className="mt-1 break-words text-sm leading-5 text-slate-700">{item.message}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-slate-600">
                    <time dateTime={Number.isFinite(Date.parse(item.date)) ? item.date : undefined}>{formatDate(item.date)}</time>
                    {isMessage ? <Link onClick={() => { if (personal && !item.read) onMarkAsRead(item.id); }} href={"/messages?c=" + encodeURIComponent(link.slice(9))} className="inline-flex min-h-9 items-center font-bold text-amber-900">Ouvrir <ChevronRight aria-hidden="true" className="size-3" /></Link> : link && link !== "notifications" ? <button type="button" className="min-h-9 font-bold text-amber-900" onClick={() => { if (personal && !item.read) onMarkAsRead(item.id); onNavigateTab(link); }}>Ouvrir</button> : null}
                  </div>
                </div>
                <div className="flex shrink-0">
                  {personal && !item.read && <button type="button" onClick={() => onMarkAsRead(item.id)} className="grid size-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100" aria-label="Marquer comme lue"><CheckCheck aria-hidden="true" className="size-4" /></button>}
                  {personal && <button type="button" onClick={() => onDeleteNotification(item.id)} className="grid size-10 place-items-center rounded-lg text-slate-600 hover:bg-red-50 hover:text-red-700" aria-label="Supprimer la notification"><Trash2 aria-hidden="true" className="size-4" /></button>}
                </div>
              </li>;
            })}
          </ul>
        )}
        {visible.length > limit && <button type="button" onClick={() => setLimit(limit + 12)} className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-800">Afficher plus</button>}
      </section>
    </main>
  );
}
