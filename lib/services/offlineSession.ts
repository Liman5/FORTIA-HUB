"use client";

/** A local offline loan is not a server session and grants no new purchase.
 * It only identifies the last account actually verified by /api/auth/session.
 * The encrypted copy itself remains separately limited to 48 hours. */
export const OFFLINE_TTL_MS = 48 * 60 * 60 * 1000;
export const OFFLINE_LEASE_KEY = "fortia:offline-owner-v1";
export const OFFLINE_LEASE_EVENT = "fortia:offline-owner";
const OFFLINE_LOCK_KEY = "fortia:offline-locked-v1";
const OWNER_RE = /^[A-Za-z0-9_-]{1,128}$/;
type ReadStorage = Pick<Storage, "getItem">;
type Lease = { owner: string; checkedAt: number };
function storage(): Storage | undefined {
  try { return typeof localStorage === "undefined" ? undefined : localStorage; }
  catch { return undefined; }
}
export type OfflineLeaseState = "ready" | "signed-out" | "missing" | "locked" | "expired" | "invalid" | "unavailable";
export function localAccountOwner(store: ReadStorage | undefined = storage()): string | null {
  try {
    if (!store || store.getItem("fortia_user_logged_in") !== "true") return null;
    const id = JSON.parse(store.getItem("fortia_user_profile") || "null")?.id;
    return typeof id === "string" && OWNER_RE.test(id) ? id : null;
  } catch { return null; }
}
export function offlineLeaseState(store: ReadStorage | undefined = storage(), now = Date.now()): OfflineLeaseState {
  if (!store) return "unavailable";
  try {
    const owner = localAccountOwner(store);
    if (!owner) return "signed-out";
    if (store.getItem(OFFLINE_LOCK_KEY) === owner) return "locked";
    const raw = store.getItem(OFFLINE_LEASE_KEY);
    if (!raw) return "missing";
    const lease: Lease = JSON.parse(raw);
    if (!lease || !OWNER_RE.test(lease.owner) || owner !== lease.owner ||
        !Number.isSafeInteger(lease.checkedAt) || lease.checkedAt <= 0 || now < lease.checkedAt) return "invalid";
    return now - lease.checkedAt > OFFLINE_TTL_MS ? "expired" : "ready";
  } catch { return "invalid"; }
}
export function leaseOwner(store: ReadStorage | undefined, now = Date.now()): string | null {
  return store && offlineLeaseState(store, now) === "ready" ? localAccountOwner(store) : null;
}
export function activeOfflineOwner(): string | null { return leaseOwner(storage()); }
function notify() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OFFLINE_LEASE_EVENT));
}
export function clearOfflineSession() {
  try { storage()?.removeItem(OFFLINE_LEASE_KEY); storage()?.removeItem(OFFLINE_LOCK_KEY); } catch { /* unavailable */ }
  notify();
}
export function lockOfflineSession() {
  const owner = localAccountOwner();
  try {
    const store = storage();
    store?.removeItem(OFFLINE_LEASE_KEY);
    if (owner) store?.setItem(OFFLINE_LOCK_KEY, owner);
  } catch { /* unavailable */ }
  notify();
}
export function recordVerifiedOfflineSession(owner: string): void {
  if (!OWNER_RE.test(owner)) { clearOfflineSession(); return; }
  const store = storage();
  if (!store) return;
  try {
    const profile = JSON.parse(store.getItem("fortia_user_profile") || "null");
    if (store.getItem("fortia_user_logged_in") !== "true" || profile?.id !== owner) return;
    store.setItem(OFFLINE_LEASE_KEY, JSON.stringify({ owner, checkedAt: Date.now() }));
    store.removeItem(OFFLINE_LOCK_KEY);
    notify();
  } catch { /* no local loan if storage is unavailable */ }
}
export function assertOfflineOwner(owner: string) {
  if (!owner || owner !== activeOfflineOwner())
    throw new Error("Reconnectez-vous au compte qui a téléchargé ces supports.");
}
export async function checkedFetch(path: string): Promise<Response> {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),5000);
  try {return await fetch(path,{cache:"no-store",credentials:"same-origin",signal:controller.signal});}
  finally {clearTimeout(timer);}
}
export async function verifiedOfflineOwner(expected: string, onlineCheck = false): Promise<void> {
  if (!OWNER_RE.test(expected)) throw Error("Compte de téléchargement indisponible.");
  if (typeof navigator !== "undefined" && navigator.onLine &&
      (onlineCheck || activeOfflineOwner() !== expected)) {
    // A network timeout does not lift the existing local deadline. An actual
    // HTTP denial always wins over the local state.
    const beforeLock=storage()?.getItem(OFFLINE_LOCK_KEY);
    let response: Response | undefined;
    try {
      response = await checkedFetch("/api/auth/session");
    } catch { /* network unavailable; use only a pre-existing valid loan */ }
    if (response) {
      const data = response.ok ? await response.json().catch(() => null) : null;
      if (!response.ok || String(data?.user?.id || "") !== expected) {
        if (response.status === 401 || response.status === 403 || response.ok) clearOfflineSession();
        throw Error("La session en ligne ne permet pas cet accès.");
      }
      if (storage()?.getItem(OFFLINE_LOCK_KEY)!==beforeLock) throw Error("Accès local verrouillé.");
      recordVerifiedOfflineSession(expected);
    }
  }
  assertOfflineOwner(expected);
}
