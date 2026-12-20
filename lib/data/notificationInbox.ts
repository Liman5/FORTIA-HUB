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
