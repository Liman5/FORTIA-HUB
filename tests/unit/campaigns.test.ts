import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  defaults,
  channels,
  eligible,
  headerDecoration,
  status,
  settings,
  due,
  destination,
  campaign,
  target,
  type Campaign,
} from "../../lib/data/campaigns";
import { canWriteDomain } from "../../lib/shared/adminRoles";

const now = Date.UTC(2026, 11, 23, 12);
const base = defaults().items[0];
const promo: Campaign = {
  ...base,
  channel: channels[1],
  pages: ["/", "/product/offre", "/course/excel"],
};

test("five editable creatives, one initial screen and distinct WebP originals", () => {
  const s = settings.parse(defaults());
  assert.equal(s.items.length, 5);
  assert.equal(new Set(s.items.map((i) => i.image)).size, 5);
  for (const i of s.items) {
    const data = readFileSync("public" + i.image);
    assert.equal(data.toString("ascii", 8, 12), "WEBP");
    assert.ok(data.length < 150000);
    assert.deepEqual(
      [i.duration, i.href, i.frequency, i.countdown],
      [5, "/", "Session", true],
    );
  }
  assert.deepEqual(eligible(s, "/academy", [], now), [base]);
  assert.deepEqual(eligible({ ...s, launch: false }, "/", [], now), []);
});
test("publication is inclusive, expiration exclusive, audience and priority independent", () => {
  const high: Campaign = {
    ...promo,
    id: "high",
    start: new Date(now).toISOString(),
    end: new Date(now + 5000).toISOString(),
    priority: 3,
    audience: "Connecté",
  };
  const s = { ...defaults(), items: [promo, high] };
  assert.equal(status(high, now - 1), "Programmé");
  assert.equal(status(high, now + 5000), "Terminé");
  assert.deepEqual(eligible(s, "/home", ["Connecté"], now), [high, promo]);
  assert.deepEqual(eligible(s, "/product/offre", ["Visiteur"], now), [promo]);
  assert.deepEqual(eligible(s, "/course/excel", [], now), [promo]);
  assert.deepEqual(eligible(s, "/course/autre", [], now), []);
});
test("sensitive routes, unsafe links, impossible dates and crops are refused", () => {
  for (const path of [
    "/course/excel/learn",
    "/member/kyc",
    "/payments",
    "/cart",
    "/admin",
    "/login",
    "/product/x%2Flearn",
  ]) {
    assert.equal(target(path), false);
    assert.deepEqual(eligible(defaults(), path, [], now), []);
  }
  for (const url of [
    "//evil.com",
    "javascript:alert(1)",
    "data:text/html,a",
    "https://user:pass@example.org",
    "/api/redirect",
    "/\\example.org",
    "http://example.org",
  ])
    assert.equal(destination(url), false);
  for (const url of [
    "/",
    "/campagne",
    "/academy?categorie=test",
    "/product/abc",
    "https://example.org/offer",
  ])
    assert.ok(destination(url));
  for (const change of [
    { x: 101 },
    { y: -1 },
    { zoom: 301 },
    { duration: 0 },
    { image: "javascript:x" },
    { start: "bad" },
    { start: "2027-01-01T00:00:00Z", end: "2026-01-01T00:00:00Z" },
  ])
    assert.equal(campaign.safeParse({ ...base, ...change }).success, false);
  assert.equal(
    settings.safeParse({ ...defaults(), items: [base, base] }).success,
    false,
  );
});
test("a new session starts with no stored impression, persistent frequencies retain theirs", () => {
  assert.ok(due(promo, 0, now));
  assert.ok(!due(promo, now, now + 5000));
  assert.ok(!due({ ...promo, frequency: "Unique" }, now, now + 86400000));
  assert.ok(due({ ...promo, frequency: "Jour" }, now, now + 86400000));
  const interval: Campaign = {
    ...promo,
    frequency: "Intervalle",
    interval: 10,
  };
  assert.ok(!due(interval, now, now + 599999));
  assert.ok(due(interval, now, now + 600000));
});
test("content permissions protect campaigns", () => {
  for (const role of ["financier", "kyc", "superviseur"])
    assert.equal(canWriteDomain(role, "content"), false);
  for (const role of ["general", "superadmin"])
    assert.equal(canWriteDomain(role, "content"), true);
});

test("only an enabled, targeted and renderable decoration can fill the header", () => {
  const theme = "Noël";
  const header: Campaign = { ...base, id: "holiday-strip", channel: channels[2], theme };
  const placeholder: Campaign = { ...header, id: "empty-custom", theme: "Personnalisé", image: "", priority: 999 };
  const normal: Campaign = { ...header, id: "normal", theme: "Normal", priority: 9 };
  const cfg = { ...defaults(), launch: false, items: [placeholder, normal, { ...promo, id: "popup", priority: 99 }, header] };
  assert.equal(headerDecoration(eligible(cfg, "/", [], now))?.id, header.id);
  assert.equal(headerDecoration(eligible(cfg, "/home", [], now))?.id, header.id);
  assert.equal(headerDecoration(eligible(cfg, "/academy", [], now)), undefined);
  cfg.items[3] = { ...header, enabled: false };
  assert.equal(headerDecoration(eligible(cfg, "/", [], now)), undefined);
});
