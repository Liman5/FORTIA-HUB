import type { AppNotification } from "@/lib/types";

export type NotificationMutation = "read" | "delete";

export type NotificationSnapshot = {
  row: AppNotification;
  index: number;
  followingId?: string;
};

export function canMutatePersonalNotification(row: AppNotification): boolean {
  // An absent classification is not permission to run a shared/global action.
  return row.isGlobal === false;
}

export function captureNotificationRows(
  rows: AppNotification[],
  ids: ReadonlySet<string>,
  operation: NotificationMutation,
): NotificationSnapshot[] {
  return rows.flatMap((row, index) =>
    ids.has(row.id) && canMutatePersonalNotification(row) && (operation === "delete" || !row.read)
      ? [{ row, index, followingId: rows[index + 1]?.id }]
      : [],
  );
}

export function updateNotificationRows(
  rows: AppNotification[],
  ids: ReadonlySet<string>,
  operation: NotificationMutation,
): AppNotification[] {
  return rows.flatMap(row => {
    if (!ids.has(row.id) || !canMutatePersonalNotification(row)) return [row];
    if (operation === "delete") return [];
    return [row.read ? row : { ...row, read: true }];
  });
}

export function restoreNotificationRows(
  rows: AppNotification[],
  snapshots: NotificationSnapshot[],
  operation: NotificationMutation,
): AppNotification[] {
  let next = rows;
  for (const { row, index, followingId } of snapshots) {
    if (!canMutatePersonalNotification(row)) continue;
    const current = next.findIndex(item => item.id === row.id);
    if (operation === "read") {
      // Restore only the read flag, never the rest of a newer row or a deleted row.
      if (current >= 0 && next[current].read !== row.read && canMutatePersonalNotification(next[current])) {
        next = next.map(item => item.id === row.id ? { ...item, read: row.read } : item);
      }
    } else if (current < 0) {
      const following = followingId ? next.findIndex(item => item.id === followingId) : -1;
      const date = Date.parse(row.date);
      const firstOlder = Number.isFinite(date) ? next.findIndex(item => Date.parse(item.date) < date) : -1;
      const at = following >= 0 ? following : firstOlder >= 0 ? firstOlder : Math.min(index, next.length);
      next = [...next.slice(0, at), row, ...next.slice(at)];
    }
  }
  return next;
}

/** Personal unread count drives the badge and filter; shared notices stay read-only. */
export function isUnreadPersonal(row: AppNotification): boolean {
  return canMutatePersonalNotification(row) && !row.read;
}
export function orderNotifications(rows: readonly AppNotification[]): AppNotification[] {
  const timestamp=(row:AppNotification)=>{const time=Date.parse(row.date);return Number.isFinite(time)?time:Number.NEGATIVE_INFINITY;};
  return [...rows].sort((a,b)=>timestamp(b)-timestamp(a));
}
/** Stable UTC day buckets, matching displayed date/time. */
export function groupNotifications(rows: readonly AppNotification[], now = Date.now()) {
  const today=new Date(now).toISOString().slice(0,10);
  const yesterday=new Date(now-86_400_000).toISOString().slice(0,10);
  const groups=[{label:"Aujourd’hui",rows:[] as AppNotification[]},{label:"Hier",rows:[] as AppNotification[]},{label:"Plus anciennes",rows:[] as AppNotification[]}];
  for(const row of rows){
    const date=Date.parse(row.date);
    const day=Number.isFinite(date)?new Date(date).toISOString().slice(0,10):"";
    groups[day===today?0:day===yesterday?1:2].rows.push(row);
  }
  return groups.filter(group=>group.rows.length);
}
export const notificationDateFormat=new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"});
export function formatNotificationDate(value:string):string{
  const date=Date.parse(value);
  return Number.isFinite(date)?notificationDateFormat.format(date):"Date indisponible";
}
export function notificationBadge(count:number):string{
  return count>99?"99+":String(Math.max(0,count));
}
