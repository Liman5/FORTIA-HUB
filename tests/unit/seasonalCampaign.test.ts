import assert from "node:assert/strict";
import test from "node:test";
import { CAMPAIGN_TITLE_LIMIT, initialSeasonalCampaign, isCampaignCtaHref, isCampaignImageUrl, isCampaignInternalHref, normalizeSeasonalCampaign } from "../../lib/data/seasonalCampaign";
import { writeActionSchemas } from "../../lib/validation/write";
import { WRITE_POLICIES } from "../../lib/server/writeAuthorization";

const campaign = {
  enabled: true,
  event: "noel",
  title: "  Un Noël chez Fortia  ",
  imageUrl: " https://cdn.example.test/noel.webp ",
  ctaHref: " /course/nouveaut%C3%A9 ",
  decorateNavbar: true,
  showHomeIntro: false,
};

test("missing or unknown campaigns fail closed; switching off removes all decoration", () => {
  assert.deepEqual(normalizeSeasonalCampaign(null), {
    enabled: false, event: "off", title: "", imageUrl: "", ctaHref: "", decorateNavbar: false, showHomeIntro: false,
  });
  const unknown = normalizeSeasonalCampaign({ ...campaign, event: "unexpected", showHomeIntro: true });
  assert.equal(unknown.enabled, false);
  assert.equal(unknown.event, "off");
  assert.equal(unknown.decorateNavbar, false);
  assert.equal(unknown.showHomeIntro, false);
});

test("public projection trims individual values and does not expose other record fields", () => {
  const publicConfig = normalizeSeasonalCampaign({ ...campaign, internalNotes: "ged", title: "a".repeat(500) });
  assert.equal(publicConfig.ctaHref, "/course/nouveaut%C3%A9");
  assert.equal(publicConfig.imageUrl, "https://cdn.example.test/noel.webp");
  assert.equal(publicConfig.title.length, CAMPAIGN_TITLE_LIMIT);
  assert.equal("internalNotes" in publicConfig, false);
});

test("navbar decoration and campaign landing are independent on active seasonal events", () => {
  const navOnly = normalizeSeasonalCampaign({ ...campaign, enabled: false, event: "1er-mai", showHomeIntro: false });
  assert.equal(navOnly.decorateNavbar, true);
  assert.equal(navOnly.enabled, false);
  const landingOnly = normalizeSeasonalCampaign({ ...campaign, event: "halloween", decorateNavbar: false, showHomeIntro: true });
  assert.equal(landingOnly.decorateNavbar, false);
  assert.equal(landingOnly.enabled, true);
  assert.equal(landingOnly.showHomeIntro, true);
});

test("CTA accepts only useful same-site links and images require a safe relative or HTTPS URL", () => {
  for (const link of ["/", "/academy#formations", "/product/ma%C3%AEtriser-tout", "/marketplace?type=pdf", "/services"]) {
    assert.equal(isCampaignInternalHref(link), true, link);
  }
  for (const link of ["https://offsite.example", "//offsite.example", "/%2foffsite.example", "/%5Coffsite.example", "/api/a", "/admin", "/_next/a", "javascript:0", "/%zz", "/a%0d%0a", "/a%252f"]) {
    assert.equal(isCampaignInternalHref(link), false, link);
  }
  assert.equal(isCampaignCtaHref("/product/ma%C3%AEtriser-tout"), true);
  assert.equal(isCampaignCtaHref("/academy"), true);
  for (const url of ["/services", "/academy?q=f", "/course/../academy", "/product/a%2Fb", "/course/a%3Fb", "/product/a?b"]) assert.equal(isCampaignCtaHref(url), false, url);
  assert.equal(isCampaignImageUrl("https://assets.example.test/noel.webp"), true);
  assert.equal(isCampaignImageUrl("/images/noel.webp"), true);
  for (const url of ["http://assets.example.test/a", "https://u:p@example.test/a", "data:text/html,test", "//assets.example.test/a"]) {
    assert.equal(isCampaignImageUrl(url), false, url);
  }
});

test("campaign mutations remain strictly validated and reserved to the content admin domain", () => {
  assert.deepEqual(WRITE_POLICIES["save-seasonal-campaign"], { actor: "admin", adminDomain: "content" });
  const schema = writeActionSchemas["save-seasonal-campaign"];
  assert.equal(schema.safeParse(campaign).success, true);
  for (const invalid of [{ decorateNavbar: "false" }, { ctaHref: "//external.example" }, { imageUrl: "javascript:0" }, { event: "whatever" }, { title: "a".repeat(101) }, { key: "another-config" }]) {
    assert.equal(schema.safeParse({ ...campaign, ...invalid }).success, false);
  }
});


test("first Christmas campaign ends after Jan 2 UTC; outside this window no event is inferred", () => {
  assert.equal(initialSeasonalCampaign(new Date("2026-12-19T23:59:59Z")).enabled, false);
  const launch = initialSeasonalCampaign(new Date("2026-12-20T00:00:00Z"));
  assert.equal(launch.event, "noel");
  assert.equal(launch.enabled, true);
  assert.equal(launch.showHomeIntro, true);
  assert.equal(launch.decorateNavbar, false);
  assert.equal(initialSeasonalCampaign(new Date("2027-01-02T23:59:59Z")).enabled, true);
  assert.equal(initialSeasonalCampaign(new Date("2027-01-03T00:00:00Z")).event, "off");
});
