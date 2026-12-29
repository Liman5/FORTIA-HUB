"use client";
import { readInstalledBuild } from "./mobileUpdate";

type Permission = NotificationPermission | "unsupported";
export type NativeListener = { remove(): Promise<void> | void };
type Listener = NativeListener;
type ListenerResult = Listener | PromiseLike<Listener>;
// The JS exported by Capacitor Android returns a synchronous listener handle;
// the @capacitor/core proxy can return a Promise. Support both contracts.
export async function subscribeNativeListener(register: () => ListenerResult): Promise<Listener> {
  const handle = await register();
  if (!handle || typeof handle.remove !== "function") throw new Error("Invalid native listener");
  return handle;
}
export async function removeNativeListener(handle: Listener | undefined): Promise<void> {
  try { await handle?.remove(); } catch { /* Native bridge may already be disposed. */ }
}
type NativeEvent = {
  value?: string;
  error?: string;
  canGoBack?: boolean;
  isActive?: boolean;
  data?: { url?: string; kind?: string; tag?: string };
  notification?: { data?: { url?: string; kind?: string; tag?: string } };
};
type NativePush = {
  addListener(event: string, callback: (value: NativeEvent) => void): ListenerResult;
  checkPermissions(): Promise<{ receive: string }>;
  requestPermissions(): Promise<{ receive: string }>;
  register(): Promise<void>;
  unregister(): Promise<void>;
  removeAllDeliveredNotifications(): Promise<void>;
};
type NativeApp = {
  addListener: NativePush["addListener"];
  exitApp(): Promise<void>;
  getInfo?(): Promise<{ id: string; build: string; version: string }>;
};
type Plugins = { App?: NativeApp; PushNotifications?: NativePush };
export const nativeInboxEvent = "fortia:native-push-received";
export const nativePermissionEvent = "fortia:native-push-permission";

export function isNativeAndroid() {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("FortiaAndroid/");
}
export function nativePlugins(): Plugins | undefined {
  if (typeof window === "undefined") return;
  return (window as Window & { Capacitor?: { Plugins?: Plugins } }).Capacitor?.Plugins;
}
function plugin() {
  return isNativeAndroid() && navigator.userAgent.includes("FCMReady")
    ? nativePlugins()?.PushNotifications : undefined;
}
export function nativePushAvailable() {
  return !!plugin();
}
export function normalizeNativePermission(receive: string): Permission {
  if (receive === "granted") return "granted";
  if (receive === "prompt" || receive === "prompt-with-rationale") return "default";
  return "denied";
}
export function nativeNotificationUrl(value: string | undefined) {
  try {
    const url = new URL(value || "/member", "https://www.fortiahub.com");
    if (url.protocol !== "https:" || url.port || url.username || url.password ||
      !["www.fortiahub.com", "fortiahub.com"].includes(url.hostname)) return null;
    return url.pathname + url.search + url.hash;
  } catch { return null; }
}
let permission: Permission = "default";
function updatePermission(next: Permission): Permission {
  const changed = permission !== next;
  permission = next;
  if (changed && typeof window !== "undefined") window.dispatchEvent(new Event(nativePermissionEvent));
  return permission;
}
export function nativePermission(): Permission {
  return nativePushAvailable() ? permission : "unsupported";
}
export async function readNativePermission(request = false): Promise<Permission> {
  const push = plugin();
  if (!push) return updatePermission("unsupported");
  try {
    const result = await (request ? push.requestPermissions() : push.checkPermissions());
    return updatePermission(normalizeNativePermission(result.receive));
  } catch { return updatePermission("denied"); }
}

let owner: string | null = null;
let generation = 0;
let pending: Promise<boolean> | null = null;
let abort: AbortController | null = null;
let cancel: (() => void) | null = null;
let disconnecting: Promise<void> | null = null;
const tokenKey = "fortia:fcmNative";
function token(): string {
  try { return localStorage.getItem(tokenKey) || ""; } catch { return ""; }
}
function storeToken(value: string) {
  try {
    if (value) localStorage.setItem(tokenKey, value);
    else localStorage.removeItem(tokenKey);
  } catch {}
}
function invalidateRegistration() {
  generation++;
  abort?.abort();
  abort = null;
  cancel?.();
  cancel = null;
  pending = null;
}
export function setNativePushOwner(next: string | null) {
  if (owner === next) return;
  const previous = owner;
  owner = next;
  invalidateRegistration();
  // A transition between users must not allow a token/notification registered
  // for the previous session to survive locally.
  if (previous) void disconnectNativePush(false);
}
export function registerNativePush(): Promise<boolean> {
  const push = plugin();
  if (!push || !owner) return Promise.resolve(false);
  if (pending) return pending;
  const identity = owner;
  const epoch = generation;
  const current = () => owner === identity && generation === epoch;
  const controller = new AbortController();
  abort = controller;
  let registration: Promise<boolean>;
  registration = (async () => {
    let tokenListener: Listener | undefined;
    let errorListener: Listener | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    function retain(handle: Listener, event: "token" | "error") {
      if (finished) { void removeNativeListener(handle); return; }
      if (event === "token") tokenListener = handle;
      else errorListener = handle;
    }
    try {
      if (disconnecting) await disconnecting;
      if (!current() || await readNativePermission() !== "granted" || !current()) return false;
      const configured = await fetch("/api/push/fcm", { cache: "no-store", signal: controller.signal })
        .then(response => response.ok ? response.json() : null).catch(() => null);
      if (!configured?.configured || !current()) return false;
      const value = new Promise<string>((resolve) => {
        cancel = () => resolve("");
        timer = setTimeout(() => resolve(""), 12000);
        const subscriptions = Promise.allSettled([
          subscribeNativeListener(() => push.addListener("registration", event => resolve(event.value || ""))).then(handle => retain(handle, "token")),
          subscribeNativeListener(() => push.addListener("registrationError", () => resolve(""))).then(handle => retain(handle, "error")),
        ]);
        void subscriptions.then(async results => {
          if (results.some(result => result.status === "rejected") || !current()) { resolve(""); return; }
          try { await push.register(); } catch { resolve(""); }
        });
      });
      const result = await value;
      if (!result || !current()) return false;
      storeToken(result);
      const app = nativePlugins()?.App;
      let versionCode: number | null = null;
      if (app?.getInfo) {
        let buildTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          versionCode = readInstalledBuild(await Promise.race([
            app.getInfo(),
            new Promise<null>(resolve => { buildTimer = setTimeout(() => resolve(null), 1500); }),
          ]));
        } catch { /* Registration must continue even if native metadata is unavailable. */ }
        finally { if (buildTimer !== undefined) clearTimeout(buildTimer); }
      }
      if (!current()) return false;
      const response = await fetch("/api/push/fcm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: result, platform: "android", ...(versionCode !== null ? { versionCode } : {}) }),
        signal: controller.signal,
      });
      return response.ok && current();
    } catch { return false; }
    finally {
      finished = true;
      if (timer) clearTimeout(timer);
      void removeNativeListener(tokenListener);
      void removeNativeListener(errorListener);
      if (generation === epoch) {
        abort = null;
        cancel = null;
      }
    }
  })().finally(() => { if (pending === registration) pending = null; });
  pending = registration;
  return registration;
}
export function disconnectNativePush(removeServer = true): Promise<void> {
  invalidateRegistration();
  const registered = token();
  storeToken("");
  if (disconnecting) return disconnecting;
  const push = plugin();
  const operation = (async () => {
    if (removeServer && registered) {
      try { await fetch("/api/push/fcm?token=" + encodeURIComponent(registered), { method: "DELETE", signal: AbortSignal.timeout(8000) }); } catch {}
    }
    if (push) {
      await Promise.allSettled([push.unregister(), push.removeAllDeliveredNotifications()]);
    }
  })().finally(() => { if (disconnecting === operation) disconnecting = null; });
  disconnecting = operation;
  return operation;
}

/** Capture the token for the authenticated, atomic logout request then stop
 * native delivery immediately. Never transfer a token through URL navigation. */
export function detachNativePushForLogout(): string | undefined {
  if (!isNativeAndroid()) return;
  const registered = token();
  owner = null;
  void disconnectNativePush(false);
  return registered || undefined;
}
