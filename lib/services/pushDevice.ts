"use client";

import { subscribeToPush, getNotifSettings, saveNotifSettings } from "./appNotifications";
import { registerFcmToken } from "./fcmClient";
import { isNativeAndroid } from "./nativePush";

export type PushChannel = "webpush" | "fcm";

let registration: Promise<PushChannel | null> | null = null;

export function connectPushDevice(): Promise<PushChannel | null> {
  if (registration) return registration;
  registration = (async () => {
    if (await subscribeToPush()) return isNativeAndroid() ? "fcm" : "webpush";
    if (await registerFcmToken()) {
      saveNotifSettings({ ...getNotifSettings(), enabled: true });
      return "fcm";
    }
    return null;
  })().finally(() => { registration = null; });
  return registration;
}
