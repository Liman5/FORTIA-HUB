import { test } from "node:test";
import assert from "node:assert/strict";
import { getStoreSlug, storeHref } from "../../lib/data/storeSlug";
import { parseStorefrontParams, publicStoreImage, storefrontIdentifier, storefrontListingHref } from "../../lib/data/storefront";
import { projectMarketplaceStores, publicStoreProductWhere, publicStoreWhere } from "../../lib/modules/marketplace/storePublicPolicy";

const seller = {
  id: "store-id", slug: "une-boutique", name: "Une boutique", status: "active", isOpen: false, isVerified: true,
  vendorId: "seller-id", vendor: { isActive: true, accountStatus: "active" },
  ownerName: "Private owner", ownerEmail: "owner@example.test", ownerPhone: "private-contact", totalRevenueUsd: 123,
  description: "Public description", logo: "", banner: "", categories: ["Ebook"], salesCount: 9,
};

test("guest and unrelated user receive only eligible storefront fields", () => {
  const stores = [
    seller,
    { ...seller, id: "pending", status: "pending" },
    { ...seller, id: "suspended", status: "suspended" },
    { ...seller, id: "blocked-owner", vendor: { isActive: true, accountStatus: "blocked" } },
  ];
  for (const viewer of [{}, { id: "different-buyer", email: "unrelated@example.test" }]) {
    const visible = projectMarketplaceStores(stores, viewer);
    assert.equal(visible.length, 1);
    assert.equal(visible[0].isOpen, false);
    for (const key of ["vendor", "vendorId", "ownerName", "ownerEmail", "ownerPhone", "totalRevenueUsd"]) assert.equal(key in visible[0], false);
  }
});

test("private workspace keeps existing authorized fields only for owner, legacy owner and admin", () => {
  assert.equal(projectMarketplaceStores([seller], { id: "seller-id" })[0].ownerPhone, "private-contact");
  assert.equal(projectMarketplaceStores([seller], { isAdmin: true })[0].ownerEmail, "owner@example.test");
  assert.equal(projectMarketplaceStores([seller], { id: "not-owner", email: seller.ownerEmail })[0].ownerEmail, undefined);
  assert.equal(projectMarketplaceStores([{ ...seller, vendorId: null, vendor: null }], { email: "OWNER@example.test" })[0].ownerEmail, seller.ownerEmail);
});

test("public catalogue requires exact linked shop, published approved products and no suspension", () => {
  assert.equal(publicStoreWhere.status, "active");
  assert.equal(publicStoreProductWhere.isPublished, true);
  assert.equal(publicStoreProductWhere.isApproved, true);
  assert.equal(publicStoreProductWhere.moderationStatus, "ok");
  assert.deepEqual(publicStoreProductWhere.type.notIn, ["course", "service"]);
});

test("canonical links preserve the persisted boutique slug and query parameters", () => {
  assert.equal(getStoreSlug({ slug: "Vitrine-officielle", name: "Other store" }), "Vitrine-officielle");
  assert.equal(storeHref({ slug: "Créateurs" }), "/vendorstore/Cr%C3%A9ateurs");
  assert.equal(storefrontIdentifier("../vendeur"), null);
  assert.equal(storefrontIdentifier("ABCDEFAB-ABCD-ABCD-ABCD-ABCDEFABCDEF")?.id, "abcdefab-abcd-abcd-abcd-abcdefabcdef");
  assert.equal(storefrontListingHref("/vendorstore/exemple", "business plan", "Modèles", 2), "/vendorstore/exemple?q=business+plan&categorie=Mod%C3%A8les&page=2");
  assert.deepEqual(parseStorefrontParams({ q: ["a", "b"], categorie: " À lire ", page: "-1" }), { query: "", category: "À lire", page: 1 });
});

test("cover and logo accept public assets, not signed URLs or internal APIs", () => {
  assert.equal(publicStoreImage("https://media.example.test/banner.webp"), "https://media.example.test/banner.webp");
  assert.equal(publicStoreImage("/images/banner.webp"), "/images/banner.webp");
  assert.equal(publicStoreImage("https://r2.example.test/key?X-Amz-Signature=hidden"), "");
  assert.equal(publicStoreImage("/images/../api/account"), "");
  assert.equal(publicStoreImage("//another.example.test/logo.webp"), "");
  assert.equal(publicStoreImage("javascript:alert(1)"), "");
});
