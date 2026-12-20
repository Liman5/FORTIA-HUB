import assert from "node:assert/strict";
import { test } from "node:test";
import { isLocallyCacheable } from "../../lib/services/api/http";

test("only explicitly public editorial JSON can be kept on device", () => {
  assert.equal(isLocallyCacheable("/api/site", "public, max-age=30"), true);
  assert.equal(isLocallyCacheable("/api/banners?active=1", "public, s-maxage=15"), true);
  assert.equal(isLocallyCacheable("/api/banners", "public, max-age=30"), false);
  assert.equal(isLocallyCacheable("/api/bootstrap", "public, max-age=30"), false);
  assert.equal(isLocallyCacheable("/api/catalog?all=1&includeUnpublished=1", "public, max-age=30"), false);
  assert.equal(isLocallyCacheable("/api/me?view=notifications", "public, max-age=30"), false);
});

test("no-store and private override a public directive", () => {
  assert.equal(isLocallyCacheable("/api/site", "public, private"), false);
  assert.equal(isLocallyCacheable("/api/site", "public, no-store"), false);
  assert.equal(isLocallyCacheable("/api/site", "max-age=300"), false);
});
