"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {notificationDeepLink} from "@/lib/data/notificationTarget";
import { Bell, BellRing, CheckCheck, ChevronRight, MessageCircle, Trash2, AlertTriangle, CheckCircle2, Settings2 } from "lucide-react";
import type { AppNotification } from "../types";
import { getNotificationPermission, requestNotificationPermission } from "@/lib/services/appNotifications";
import { connectPushDevice } from "@/lib/services/pushDevice";
import { nativePermissionEvent } from "@/lib/services/nativePush";
import styles from "./NotificationCenter.module.css";
import { isUnreadPersonal, orderNotifications, groupNotifications, formatNotificationDate } from "@/lib/data/notificationInbox";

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
  const ordered=orderNotifications(notifications);
  const unread=ordered.filter(isUnreadPersonal);
  const visible=filter==="unread"?unread:ordered;
  const groups=groupNotifications(visible.slice(0,limit));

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
    <main className={styles.page}>
      <header className={styles.hero}>
        <div className={styles.heroIcon}><Bell size={24} aria-hidden="true"/></div>
        <div><h1>Notifications</h1><p className={styles.subtitle}>{unread.length ? `${unread.length} notification${unread.length>1?"s":""} non lue${unread.length>1?"s":""}` : "Vous êtes à jour."}</p></div>
      </header>
      <section aria-label="Historique" className={styles.inbox}>
        {actionError && <p role="alert" className={styles.error}>{actionError}</p>}
        <div className={styles.toolbar}>
          <div className={styles.segment} aria-label="Filtrer les notifications">
            <button type="button" aria-pressed={filter==="all"} onClick={()=>{setFilter("all");setLimit(12);}} className={styles.filter}>Toutes</button>
            <button type="button" aria-pressed={filter==="unread"} onClick={()=>{setFilter("unread");setLimit(12);}} className={styles.filter}>Non lues <span>{unread.length}</span></button>
          </div>
          {!!unread.length && <button type="button" className={styles.readAll} onClick={onMarkAllAsRead}><CheckCheck size={18} aria-hidden="true"/> Tout marquer comme lu</button>}
        </div>
        {groups.length===0?<div className={styles.empty}><Bell size={28} aria-hidden="true"/><strong>{filter==="unread"?"Vous avez tout lu":"Aucune notification"}</strong><p>{filter==="unread"?"Vos nouvelles alertes apparaîtront ici.":"Vous retrouverez vos messages, commandes et actualités ici."}</p></div>:groups.map(group=>
          <section className={styles.group} key={group.label} aria-label={group.label}>
            <h2>{group.label}</h2>
            <ul className={styles.list}>{group.rows.map(item=>{
              const link=item.linkTab||"", isMessage=link.startsWith("messages:"), personal=item.isGlobal===false, isUnread=isUnreadPersonal(item);
              const target=notificationDeepLink(link);
              const Icon=isMessage?MessageCircle:item.type==="success"?CheckCircle2:item.type==="warning"?AlertTriangle:Bell;
              return <li key={item.id} className={styles.item} data-unread={isUnread}>
                <div className={styles.itemIcon} data-type={isMessage?"message":item.type}><Icon size={20} aria-hidden="true"/></div>
                <div className={styles.content}>
                  <div className={styles.itemTitle}><h3>{item.title}</h3>{isUnread&&<span className={styles.unreadDot} role="img" aria-label="Non lue"/>}</div>
                  <p>{item.message}</p>
                  <time dateTime={Number.isFinite(Date.parse(item.date))?item.date:undefined}>{formatNotificationDate(item.date)}</time>
                  {!personal&&item.isGlobal===true&&<span className={styles.announcement}>Annonce</span>}
                  <div className={styles.itemActions}>
                    {target?<Link onClick={()=>{if(isUnread)onMarkAsRead(item.id);}} href={target} className={styles.openAction}>Ouvrir <ChevronRight size={16} aria-hidden="true"/></Link>:link&&link!=="notifications"?<button className={styles.openAction} type="button" onClick={()=>{if(isUnread)onMarkAsRead(item.id);onNavigateTab(link);}}>Ouvrir <ChevronRight size={16} aria-hidden="true"/></button>:null}
                    {isUnread&&<button type="button" className={styles.iconAction} onClick={()=>onMarkAsRead(item.id)} aria-label={"Marquer comme lue : "+item.title}><CheckCheck size={18} aria-hidden="true"/></button>}
                    {personal&&<button type="button" className={styles.deleteAction} onClick={()=>onDeleteNotification(item.id)} aria-label={"Supprimer la notification : "+item.title}><Trash2 size={18} aria-hidden="true"/></button>}
                  </div>
                </div>
              </li>;
            })}</ul>
          </section>
        )}
        {visible.length>limit&&<button type="button" onClick={()=>setLimit(limit+12)} className={styles.more}>Afficher plus</button>}
      </section>
      <details className={styles.device}>
        <summary><Settings2 size={19} aria-hidden="true"/><span><strong>Alertes sur cet appareil</strong><small>{permission===null?"Vérification…":permission==="granted"?"Autorisées":permission==="denied"?"Bloquées":permission==="unsupported"?"Non disponibles":"À configurer"}</small></span><ChevronRight size={18} aria-hidden="true"/></summary>
        <div className={styles.deviceBody}>
          <p>{permission==="denied"?"Les notifications sont bloquées. Autorisez-les dans les réglages du navigateur ou du téléphone.":permission==="unsupported"?"Ce navigateur ne propose pas les alertes. Sur iPhone, ouvrez Fortia Hub depuis l’écran d’accueil.":"Recevez les alertes même si Fortia Hub est fermé, si votre appareil les autorise."}</p>
          {permission&&permission!=="denied"&&permission!=="unsupported"&&<div className={styles.deviceActions}>
            <button type="button" disabled={!!action} onClick={enable} className={styles.primary}><BellRing size={17} aria-hidden="true"/>{action==="enable"?"Connexion…":permission==="granted"?"Reconnecter cet appareil":"Autoriser les alertes"}</button>
            {permission==="granted"&&<button type="button" disabled={!!action} onClick={test} className={styles.secondary}>{action==="test"?"Envoi…":"Envoyer un test"}</button>}
          </div>}
          <p aria-live="polite">{feedback}</p>
        </div>
      </details>
    </main>
  );
}
