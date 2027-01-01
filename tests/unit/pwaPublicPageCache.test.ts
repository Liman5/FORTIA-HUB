import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const origin = "https://www.fortiahub.com";

function rig() {
  let fetcher: (href: string) => Response = (href) => html(href);
  let now = 1_900_000_000_000;
  class TestDate extends Date {
    static now() { return now; }
  }
  const saved = new Map<string, Response>();
  const requests: Array<{ input: Request | string; init: RequestInit }> = [];
  let handle: (event: {
    request: Partial<Request>;
    waitUntil: (promise: Promise<unknown>) => void;
    respondWith: (promise: Promise<Response>) => void;
  }) => void;
  runInNewContext(script, {
    URL, Date: TestDate, Headers, Response,
    self: { location: new URL(origin), addEventListener: (name: string, callback: typeof handle) => {
      if (name === "fetch") handle = callback;
    } },
    caches: { open: async () => ({
      match: async (key: string) => saved.get(key)?.clone(),
      put: async (key: string, response: Response) => { saved.set(key, response); },
      delete: async (key: string) => saved.delete(key),
    }) },
    fetch: async (input: Request | string, init: RequestInit) => {
      requests.push({ input, init });
      return fetcher(typeof input === "string" ? input : input.url);
    },
  });
  async function navigate(path: string, headers = {}) {
    const request = { url: origin + path, method: "GET", mode: "navigate" as const, headers: new Headers(headers) };
    const wait: Promise<unknown>[] = [];
    let reply: Promise<Response> | undefined;
    handle({ request, waitUntil: (promise) => wait.push(promise), respondWith: (promise) => { reply = promise; } });
    const response = await reply;
    await Promise.all(wait);
    return response;
  }
  return { navigate, requests, saved, advance: (ms: number) => { now += ms; },
    use: (fn: typeof fetcher) => { fetcher = fn; },
    offline: () => { fetcher = () => { throw new Error("offline"); }; },
  };
}

function html(url: string, headers: Record<string, string> = {}, status = 200): Response {
  const response = new Response("Public Fortia", {
    status, headers: { "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate", ...headers },
  });
  Object.defineProperty(response, "url", { value: url });
  return response;
}

test("anonymous public pages stay network-first and support a bounded offline revisit", async () => {
  const w = rig();
  assert.equal(await (await w.navigate("/blog"))?.text(), "Public Fortia");
  assert.equal(w.requests[0].init.credentials, "omit");
  assert.ok(w.saved.has(origin + "/blog"));
  w.use((href) => html(href, {}, 503));
  assert.equal((await w.navigate("/blog"))?.status, 503);
  w.offline();
  assert.equal(await (await w.navigate("/blog"))?.text(), "Public Fortia");
  w.advance(12 * 60 * 60 * 1000 + 1);
  assert.equal((await w.navigate("/blog"))?.status, 503);
  assert.equal(w.saved.size, 0);
});

test("checkout, account, messages, notifications and API responses are never stored", async () => {
  const w = rig();
  for (const route of ["/cart", "/payments/return", "/notifications", "/messages", "/freelances/espace", "/vendor"]) {
    await w.navigate(route);
    assert.equal(typeof w.requests.at(-1)?.input, "object");
  }
  assert.equal(await w.navigate("/api/bootstrap"), undefined);
  assert.equal(w.saved.size, 0);
});

test("search variants, authorization, RSC, private HTML, JSON and failures are not stored", async () => {
  const w = rig();
  await w.navigate("/blog?query=what");
  await w.navigate("/blog", { Authorization: "test", RSC: "1" });
  w.use((href) => html(href, { "Cache-Control": "private, max-age=60" }));
  await w.navigate("/blog");
  w.use((href) => html(href, { "Cache-Control": "public, no-store" }));
  await w.navigate("/blog");
  w.use((href) => html(href, { "Content-Type": "application/json" }));
  await w.navigate("/blog");
  w.use((href) => html(href, { Vary: "Cookie" }));
  await w.navigate("/blog");
  w.use((href) => html(href, { "Set-Cookie": "example=1" }));
  await w.navigate("/blog");
  w.use((href) => html(href, {}, 404));
  assert.equal((await w.navigate("/blog"))?.status, 404);
  assert.equal(w.saved.size, 0);
});

test("an online response becoming private evicts the prior public snapshot", async () => {
  const w = rig();
  await w.navigate("/blog");
  assert.equal(w.saved.size, 1);
  w.use((href) => html(href, { "Cache-Control": "private, no-store" }));
  assert.equal((await w.navigate("/blog"))?.status, 200);
  assert.equal(w.saved.size, 0);
  assert.equal(typeof w.requests.at(-1)?.input, "object");
  w.offline();
  assert.equal((await w.navigate("/blog"))?.status, 503);
});

test("private Library navigation is never cached; offline serves the common static reader shell", async () => {
  const w=rig();
  w.use((href)=>html(href,{"Cache-Control":"private, no-store"}));
  assert.equal((await w.navigate("/library?mode=offline"))?.status,200);
  assert.equal(w.saved.size,0);
  w.saved.set(origin+"/offline-library.html",new Response("Static reader only",{headers:{"Content-Type":"text/html"}}));
  w.offline();
  assert.equal(await(await w.navigate("/library?mode=offline"))?.text(),"Static reader only");
  assert.equal(await(await w.navigate("/offline-library.html"))?.text(),"Static reader only");
  for(const route of ["/","/member","/messages","/cart","/assistance"])assert.equal(await(await w.navigate(route))?.text(),"Static reader only");
  assert.equal(w.saved.size,1);
});