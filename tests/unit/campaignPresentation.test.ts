import { test } from "node:test";
import assert from "node:assert/strict";
import { campaignCountdown, campaignSessionKey, campaignTarget } from "../../components/campaign/campaignPresentation";

test("le délai dure cinq secondes entières et le mode mouvement réduit offre l'accès immédiat", () => {
  const started = 12345;
  assert.equal(campaignCountdown(started, started, false), 5);
  assert.equal(campaignCountdown(started, started + 4999, false), 1);
  assert.equal(campaignCountdown(started, started + 5000, false), 0);
  assert.equal(campaignCountdown(started, started + 7000, false), 0);
  assert.equal(campaignCountdown(started, started, true), 0);
});

test("la même campagne a une clé stable et une nouvelle version peut se présenter", () => {
  const campaign = { event: "noel" as const, title: "Sélection du mois", imageUrl: "/fin.webp", ctaHref: "/academy" };
  assert.equal(campaignSessionKey(campaign), campaignSessionKey({ ...campaign }));
  assert.notEqual(campaignSessionKey(campaign), campaignSessionKey({ ...campaign, version: 2 }));
  assert.notEqual(campaignSessionKey(campaign), campaignSessionKey({ ...campaign, event: "halloween" }));
});

test("le configurateur résout uniquement les fiches publiques par slug", () => {
  assert.deepEqual(campaignTarget("/course/formation-en-informatique-2"), { kind: "course", slug: "formation-en-informatique-2" });
  assert.deepEqual(campaignTarget("/product/Mod%C3%A8le"), { kind: "product", slug: "Modèle" });
  for (const href of ["/settings", "https://other.test/course/x", "//other.test", "/course/foo/learn", "/course/%2e%2e", "/course/%5c%2fother.test", "/course/%", "/course/%00admin"]) {
    assert.equal(campaignTarget(href), null, href);
  }
});
