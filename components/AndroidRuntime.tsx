"use client";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/store/domains/contexts";
import { getNotifSettings } from "@/lib/services/appNotifications";
import {
  isNativeAndroid, nativePlugins, nativePushAvailable, nativeNotificationUrl,
  readNativePermission, registerNativePush, setNativePushOwner,
  subscribeNativeListener, removeNativeListener, type NativeListener,
} from "@/lib/services/nativePush";

type Listener = NativeListener;

export function AndroidRuntime() {
  const { isUserLoggedIn, userProfile, sessionChecking } = useAuth();
  const [offline, show] = useState(false);
  const [promo, promote] = useState(false);
  const owner = isUserLoggedIn && !sessionChecking ? userProfile?.id ?? null : null;
  const ownerRef = useRef(owner);
  const checkingRef = useRef(sessionChecking);
  const initialTarget = useRef<string | null>(null);
  useEffect(() => {
    checkingRef.current = sessionChecking;
    if (!sessionChecking && initialTarget.current) {
      const target = initialTarget.current;
      initialTarget.current = null;
      if (owner) location.assign(location.origin + target);
    }
  }, [sessionChecking, owner]);
  useEffect(() => { ownerRef.current = owner; }, [owner]);
  useEffect(() => {
    if (!isNativeAndroid()) {
      let hidden = false;
      try { hidden = localStorage.getItem("fortia:hideAndroid") === "1"; } catch {}
      if (/Android/i.test(navigator.userAgent) && !hidden) {
        const controller = new AbortController();
        void fetch("/api/academy/settings?promo=1", { signal: controller.signal })
          .then(r => r.json()).then(v => promote(v.promote === true)).catch(() => {});
        return () => controller.abort();
      }
      return;
    }
    document.documentElement.dataset.android = "true";
    const update = () => show(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    const app = nativePlugins()?.App;
    const push = nativePushAvailable() ? nativePlugins()?.PushNotifications : undefined;
    const handles: Listener[] = [];
    let disposed = false;
    function track(register: Parameters<typeof subscribeNativeListener>[0]) {
      void subscribeNativeListener(register).then(listener => {
        if (disposed) void removeNativeListener(listener);
        else handles.push(listener);
      }).catch(() => {});
    }
    if (app) {
      track(() => app.addListener("backButton", event => {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
        else if (event.canGoBack) history.back();
        else void app.exitApp().catch(() => {});
      }));
      track(() => app.addListener("appStateChange", event => {
        if (!event.isActive) return;
        update();
        void readNativePermission().then(permission => {
          if (!disposed && ownerRef.current && permission === "granted" && getNotifSettings().enabled)
            void registerNativePush();
        });
      }));
    }
    if (push) track(() => push.addListener("pushNotificationActionPerformed", event => {
      const target = nativeNotificationUrl(event.notification?.data?.url);
      if (!target) return;
      // Cold-start taps can arrive before server session verification completes.
      if (checkingRef.current) initialTarget.current = target;
      else if (ownerRef.current) location.assign(location.origin + target);
    }));
    return () => {
      disposed = true;
      for (const handle of handles) void removeNativeListener(handle);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      delete document.documentElement.dataset.android;
    };
  }, []);

  useEffect(() => {
    if (!isNativeAndroid() || sessionChecking) return;
    setNativePushOwner(owner);
    if (!owner) return;
    let live = true;
    void readNativePermission().then(permission => {
      if (live && permission === "granted" && getNotifSettings().enabled) void registerNativePush();
    });
    return () => { live = false; };
  }, [owner, sessionChecking]);

  if (!promo && !offline) return null;
  return <aside role="status" className="fixed z-[95] left-3 right-3 bottom-24 mx-auto max-w-md bg-[#061e41] text-white rounded-xl shadow-lg p-3 text-sm flex items-center justify-between">
    {offline ? "Hors connexion. Certaines fonctionnalités nécessitent Internet."
      : <a href="https://play.google.com/store/apps/details?id=com.fortiahub.app" rel="noopener noreferrer" className="text-amber-300 font-bold">Télécharger FORTIA HUB sur Google Play</a>}
    <button aria-label="Fermer" className="px-3" onClick={() => {
      if (promo) { try { localStorage.setItem("fortia:hideAndroid", "1"); } catch {} }
      promote(false); show(false);
    }}>×</button>
  </aside>;
}
