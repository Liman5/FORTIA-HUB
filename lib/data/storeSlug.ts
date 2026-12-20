import { storefrontIdentifier } from "./storefront";

type StoreAddress = { id?: string; slug?: string; name?: string };

/** Prefer the persisted unique slug, never a competing boutique's display name. */
export function getStoreSlug(store: StoreAddress | null | undefined): string {
  const slug = store?.slug?.trim();
  if (slug && storefrontIdentifier(slug)) return slug;
  const id = store?.id && storefrontIdentifier(store.id)?.id;
  if (id) return id;
  return store?.name?.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "boutique";
}

export function storeHref(store: StoreAddress | null | undefined): string {
  return "/vendorstore/" + encodeURIComponent(getStoreSlug(store));
}
