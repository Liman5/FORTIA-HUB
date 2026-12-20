import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");

type WorkerEvent = Record<string, unknown> & { waitUntil: (work: Promise<unknown>) => void };
function worker(windows: unknown[] = [], rejectFirst = false) {
  const handlers = new Map<string, (event: WorkerEvent) => void>();
  const shown: Array<{ title: string; options: Record<string, unknown> }> = [];
  const opened: string[] = [];
  runInNewContext(script, {
    URL,
    self: {
      location: new URL("https://www.fortiahub.com"),
      addEventListener: (type: string, fn: (event: WorkerEvent) => void) => handlers.set(type, fn),
      registration: { showNotification: async (title: string, options: Record<string, unknown>) => {
        shown.push({ title, options });
        if (rejectFirst && shown.length === 1) throw Error("Unsupported options");
      } },
      clients: {
        matchAll: async () => windows,
        openWindow: async (url: string) => { opened.push(url); },
      },
    },
  });
  async function fire(type: string, data: Record<string, unknown>) {
    let operation: Promise<unknown> | undefined;
    handlers.get(type)?.({ ...data, waitUntil: (work) => { operation = work; } });
    assert.ok(operation, "worker lifetime is extended until the async operation finishes");
    await operation;
  }
  return { fire, shown, opened };
}

test("push displays without an open app window, and opens the exact conversation", async () => {
  const w = worker();
  await w.fire("push", { data: { json: () => ({
    title: "Nouveau message", body: "Ouvrez Fortia Hub", url: "/messages?c=abc", tag: "n-17",
  }) } });
  assert.equal(w.shown[0].title, "Nouveau message");
  assert.equal(w.shown[0].options.tag, "n-17");
  assert.equal(w.shown[0].options.renotify, false);
  await w.fire("notificationclick", { notification: { close() {}, data: w.shown[0].options.data } });
  assert.equal(w.opened[0], "https://www.fortiahub.com/messages?c=abc");
});

test("FCM fallback preserves the tag and conversation even without optional display features", async () => {
  const w = worker([], true);
  await w.fire("push", { data: { json: () => ({
    notification: { title: "Nouveau message" },
    data: { tag: "same-id", url: "https://fortiahub.com/messages?c=xyz" },
  }) } });
  assert.equal(w.shown.length, 2);
  assert.equal(w.shown[1].options.tag, "same-id");
  await w.fire("notificationclick", { notification: { close() {}, data: w.shown[1].options.data } });
  assert.equal(w.opened[0], "https://www.fortiahub.com/messages?c=xyz");
});

test("notification clicks await navigation and refuse external destinations", async () => {
  let path = "";
  let focused = false;
  const w = worker([{ navigate: async (url: string) => {
    path = url;
    return { focus: async () => { focused = true; } };
  } }]);
  await w.fire("notificationclick", { notification: { close() {}, data: { url: "//example.com/messages" } } });
  assert.equal(path, "https://www.fortiahub.com/notifications");
  assert.equal(focused, true);
  assert.equal(w.opened.length, 0);
});
