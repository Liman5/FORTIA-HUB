"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/store/domains/contexts";
import { useActiveSection } from "@/lib/store/useActiveSection";
import { NotificationCenter } from "@/components/NotificationCenter";
import { apiWritePlatform } from "@/lib/services/platformWrite";
import {
  captureNotificationRows,
  restoreNotificationRows,
  updateNotificationRows,
  type NotificationMutation,
  type NotificationSnapshot,
} from "@/lib/data/notificationInbox";
import { Lock, Loader2 } from "lucide-react";
import styles from "../NotificationCenter.module.css";

function PersonalInbox({ accountId }: { accountId: string }) {
  const { myNotifications, updatePersonalNotifications } = useAuth();
  const { setActiveTab } = useActiveSection();
  const busy = useRef(new Set<string>());
  const mounted = useRef(false);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function change(ids: string[], operation: NotificationMutation) {
    const selected = captureNotificationRows(
      myNotifications,
      new Set(ids.filter(id => !busy.current.has(id))),
      operation,
    );
    if (!selected.length) return;
    const selectedIds = new Set(selected.map(({ row }) => row.id));
    for (const id of selectedIds) busy.current.add(id);
    setActionError("");
    updatePersonalNotifications(accountId, rows => updateNotificationRows(rows, selectedIds, operation), 1);

    const failed: NotificationSnapshot[] = [];
    try {
      const action = operation === "delete" ? "delete-notification" : "mark-notification-read";
      // Mark many at once in the interface, without sending a burst of 100 requests.
      for (let i = 0; i < selected.length; i += 6) {
        const batch = selected.slice(i, i + 6);
        const results = await Promise.allSettled(batch.map(({ row }) => apiWritePlatform(action, { id: row.id })));
        for (const [index, result] of results.entries()) {
          if (result.status !== "fulfilled" || !result.value.success) failed.push(batch[index]);
        }
      }
    } finally {
      for (const id of selectedIds) busy.current.delete(id);
      const failedIds = new Set(failed.map(({ row }) => row.id));
      const savedIds = new Set([...selectedIds].filter(id => !failedIds.has(id)));
      updatePersonalNotifications(accountId, rows =>
        restoreNotificationRows(updateNotificationRows(rows, savedIds, operation), failed, operation), -1);
      if (failed.length && mounted.current) {
        setActionError(operation === "delete"
          ? "La notification n’a pas pu être supprimée. Elle a été rétablie."
          : "Certaines notifications n’ont pas pu être marquées comme lues. Réessayez.");
      }
    }
  }

  return <NotificationCenter
    notifications={myNotifications}
    actionError={actionError}
    onMarkAsRead={id => { void change([id], "read"); }}
    onMarkAllAsRead={() => { void change(myNotifications.map(item => item.id), "read"); }}
    onDeleteNotification={id => { void change([id], "delete"); }}
    onNavigateTab={setActiveTab}
  />;
}

export function NotificationsPage() {
  const { isUserLoggedIn, userProfile, sessionChecking } = useAuth();
  const router = useRouter();

  if (sessionChecking) return <div className={styles.loading} role="status"><Loader2 className={styles.spinner} size={21} aria-hidden="true"/> Chargement des notifications.</div>;

  if (!isUserLoggedIn || !userProfile.id) {
    return (
      <div className="py-16 px-4 max-w-2xl mx-auto text-center space-y-6">
        <div className="p-8 sm:p-10 bg-[#011D46]/90 border-2 border-[#D69E25]/40 rounded-3xl space-y-5 shadow-2xl relative overflow-hidden">
          <div className="w-16 h-16 rounded-2xl bg-[#D69E25]/20 border border-[#D69E25]/40 text-[#D69E25] flex items-center justify-center mx-auto shadow-inner">
            <Lock className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-black text-white">Centre de Notifications</h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed font-medium max-w-lg mx-auto">
              Connectez-vous pour consulter vos alertes personnelles et messages de commande.
            </p>
          </div>
          <button
            type="button"
            onClick={() => router.push("/login?next=%2Fnotifications")}
            className="px-6 py-3 bg-[#D69E25] text-[#021231] font-black rounded-xl text-xs shadow-lg hover:bg-amber-400 transition cursor-pointer"
          >
            Se connecter
          </button>
        </div>
      </div>
    );
  }

  return <PersonalInbox key={userProfile.id} accountId={userProfile.id} />;
}
