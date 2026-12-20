const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function storefrontIdentifier(value: string) {
  if (!value.trim() || value.length > 180 || value === "." || value === ".." || /[/\\?#\u0000-\u001f]/.test(value)) return null;
  return { slug: value, id: uuid.test(value) ? value.toLowerCase() : undefined };
}

/** Store assets already approved for public presentation; never resolve private media. */
export function publicStoreImage(value: string | null | undefined): string {
  const source = value?.trim() || "";
  if (!source || /[\u0000-\u0020\\]/.test(source)) return "";
  try {
    const local = /^\/(?!\/)/.test(source);
    const url = local ? new URL(source, "https://fortia.invalid") : new URL(source);
    if ((!local && url.protocol !== "https:") || url.username || url.password) return "";
    if (local && url.pathname.startsWith("/api/")) return "";
    // Signed R2/S3 assets are not part of the storefront's public identity.
    if (Array.from(url.searchParams.keys()).some((key) => /^(?:x-amz-|x-goog-|signature$)/i.test(key))) return "";
    return source;
  } catch {
    return "";
  }
}

export const STORE_PAGE_SIZE = 24;
export type StorefrontParams = { q?: string | string[]; categorie?: string | string[]; page?: string | string[] };

export function parseStorefrontParams(params: StorefrontParams) {
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const category = typeof params.categorie === "string" ? params.categorie.trim().slice(0, 100) : "";
  const page = typeof params.page === "string" && /^\d{1,5}$/.test(params.page) ? Number(params.page) : 1;
  return { query, category, page: Math.max(1, page) };
}

export function storefrontListingHref(path: string, query: string, category: string, page = 1) {
  const search = new URLSearchParams();
  if (query) search.set("q", query);
  if (category) search.set("categorie", category);
  if (page > 1) search.set("page", String(page));
  return path + (search.size ? "?" + search.toString() : "");
}
