import assert from "node:assert/strict";
import { test } from "node:test";
import { nativeNotificationUrl, normalizeNativePermission, setNativePushOwner, registerNativePush, detachNativePushForLogout, disconnectNativePush, subscribeNativeListener, removeNativeListener } from "../../lib/services/nativePush";

test("Android push only navigates to an HTTPS Fortia Hub route", () => {
  assert.equal(nativeNotificationUrl("/course/demo/learn?lesson=1#video"), "/course/demo/learn?lesson=1#video");
  assert.equal(nativeNotificationUrl("https://fortiahub.com/messages"), "/messages");
  for (const unsafe of ["https://evil.example/x", "//evil.example/x", "javascript:alert(1)", "http://www.fortiahub.com/", "https://www.fortiahub.com.evil.example/", "https://www.fortiahub.com:81/", "https://user@www.fortiahub.com/"]) {
    assert.equal(nativeNotificationUrl(unsafe), null, unsafe);
  }
  assert.equal(normalizeNativePermission("prompt-with-rationale"), "default");
  assert.equal(normalizeNativePermission("granted"), "granted");
  assert.equal(normalizeNativePermission("denied"), "denied");
});

test("Native bridge accepts synchronous and promised listener handles, with safe cleanup", async () => {
  let removed = 0;
  const direct = { remove: () => { removed++; } };
  const promised = { remove: async () => { removed++; } };
  assert.equal(await subscribeNativeListener(() => direct), direct);
  assert.equal(await subscribeNativeListener(() => Promise.resolve(promised)), promised);
  await removeNativeListener(direct);
  await removeNativeListener(promised);
  await removeNativeListener(undefined);
  await removeNativeListener({ remove: () => { throw Error("disposed"); } });
  assert.equal(removed, 2);
  await assert.rejects(subscribeNativeListener(() => { throw Error("bridge unavailable"); }));
});

test("Native registration is deduplicated, associated through the server, then detached at logout", async () => {
  const descriptors = Object.fromEntries(["window","navigator","localStorage","fetch"].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const values = new Map<string,string>();
  const listeners = new Map<string,(value: { value?: string }) => void>();
  let registers = 0, unregisters = 0, cleared = 0;
  const recorded: Array<{ url: string; method?: string; body?: string }> = [];
  const token = "a".repeat(64);
  const fakePush = {
    addListener: (event: string, listener: (value: { value?: string }) => void) => {
      listeners.set(event, listener);
      return { remove: async () => { listeners.delete(event); } };
    },
    checkPermissions: async () => ({receive: "granted"}),
    requestPermissions: async () => ({receive: "granted"}),
    register: async () => { registers++; listeners.get("registration")?.({ value: token }); },
    unregister: async () => { unregisters++; },
    removeAllDeliveredNotifications: async () => { cleared++; },
  };
  const replacements = {
    window: { Capacitor: { Plugins: { PushNotifications: fakePush } }, dispatchEvent: () => true },
    navigator: { userAgent: "FortiaAndroid/1 FCMReady" },
    localStorage: { getItem: (k: string) => values.get(k) ?? null, setItem: (k:string,v:string) => values.set(k,v), removeItem: (k:string) => values.delete(k) },
    fetch: async (url: string, options?: {method?:string;body?:string}) => {
      recorded.push({ url, method: options?.method, body: options?.body });
      return { ok: true, json: async () => ({ configured: true }) };
    },
  };
  try {
    for(const [key,value] of Object.entries(replacements)) Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    setNativePushOwner("user-test");
    const p1 = registerNativePush(), p2 = registerNativePush();
    assert.equal(p1,p2);
    assert.equal(await p1,true);
    assert.equal(registers,1);
    const requests = recorded.filter(r=>r.method==="POST");
    assert.equal(requests.length,1);
    assert.deepEqual(JSON.parse(requests[0].body!),{token,platform:"android"});
    assert.equal(detachNativePushForLogout(), token);
    await disconnectNativePush(false);
    assert.equal(unregisters,1);
    assert.equal(cleared,1);
    assert.equal(await registerNativePush(),false);
    assert.equal(values.size,0);
    assert.equal(listeners.size,0);
    // Previous APKs send no FortiaBuild marker, but App.getInfo reports the
    // true installed build, including older 1.0.6.
    Object.assign(replacements.window.Capacitor.Plugins, {
      App: { getInfo: async () => ({ id: "com.fortiahub.app", build: "7", version: "1.0.6" }) }
    });
    setNativePushOwner("user-test");
    assert.equal(await registerNativePush(), true);
    const withBuild = recorded.filter(r=>r.method==="POST").at(-1);
    assert.deepEqual(JSON.parse(withBuild!.body!),{token,platform:"android",versionCode:7});
    assert.equal(detachNativePushForLogout(),token);
    await disconnectNativePush(false);
  } finally {
    setNativePushOwner(null);
    for (const key of Object.keys(replacements)) {
      const descriptor = descriptors[key];
      if(descriptor) Object.defineProperty(globalThis,key,descriptor);
      else Reflect.deleteProperty(globalThis,key);
    }
  }
});
