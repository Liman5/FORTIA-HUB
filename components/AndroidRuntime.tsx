"use client";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/store/domains/contexts";
import { getNotifSettings } from "@/lib/services/appNotifications";
import { AndroidUpdateManager } from "./AndroidUpdateManager";
import { isMobileUpdateNotice, nativeUpdateEvent } from "@/lib/services/mobileUpdate";
import {
  isNativeAndroid, nativePlugins, nativePushAvailable, nativeNotificationUrl, nativeInboxEvent,
  readNativePermission, registerNativePush, setNativePushOwner,
  subscribeNativeListener, removeNativeListener, type NativeListener,
} from "@/lib/services/nativePush";

type Listener = NativeListener;

export function AndroidRuntime() {
  const { isUserLoggedIn, userProfile, sessionChecking } = useAuth();
  const [offline, show] = useState(false);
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
    if (!isNativeAndroid()) return;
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
        else if (!window.dispatchEvent(new Event("fortia:native-back", { cancelable: true }))) return;
        else if (event.canGoBack) history.back();
        else void app.exitApp().catch(() => {});
      }));
      track(() => app.addListener("appStateChange", event => {
        if (!event.isActive) return;
        update();
        // MainActivity.onStart owns the true foreground-launch event. This
        // Capacitor callback also fires on permission dialogs/focus changes;
        // redispatching here used to reopen the launch campaign over the page.
        void readNativePermission().then(permission => {
          if (!disposed && ownerRef.current && permission === "granted" && getNotifSettings().enabled)
            void registerNativePush();
        });
      }));
    }
    if (push) track(() => push.addListener("pushNotificationReceived", event => {
      if (isMobileUpdateNotice(event.data || event.notification?.data)) window.dispatchEvent(new Event(nativeUpdateEvent));
      if (ownerRef.current) window.dispatchEvent(new Event(nativeInboxEvent));
    }));
    if (push) track(() => push.addListener("pushNotificationActionPerformed", event => {
      if (isMobileUpdateNotice(event.notification?.data || event.data)) { window.dispatchEvent(new Event(nativeUpdateEvent)); return; }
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

  return <><AndroidUpdateManager />{offline && <aside role="status" className="fixed z-[110] left-3 right-3 bottom-24 mx-auto max-w-md bg-[#061e41] text-white rounded-xl shadow-lg p-3 text-sm flex items-center justify-between">
    <a href="/offline-library.html" className="font-bold text-amber-300">Hors connexion · Ouvrir mes supports téléchargés</a>
    <button aria-label="Fermer" className="px-3" onClick={() => show(false)}>×</button>
  </aside>}</>;
}