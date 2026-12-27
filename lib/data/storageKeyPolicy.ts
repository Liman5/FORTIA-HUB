/** Canonical R2 key, without accidental paths/traversal. */
export function r2KeyFromValue(value: unknown): string {
  const raw = String(value || "").trim();
  if (!raw || raw === "#") return "";
  let key = raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      if (url.username || url.password) return "";
      key = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
    } catch { return ""; }
  } else key = raw.split("?")[0].replace(/^\/+/, "");
  if (!key || /[\\\u0000-\u001f]/.test(key)) return "";
  const parts = key.split("/");
  if (parts.length < 3 || parts.some(part => !part || part === "." || part === "..")) return "";
  return key;
}
export const isSafeEntityId = (value: string) => /^[A-Za-z0-9_-]{1,160}$/.test(value);
export function isOwnedTemporaryEntity(entityId: string, userId: string): boolean {
  if (!userId || !isSafeEntityId(userId)) return false;
  return ["new", "kyc", "store", "draft"].some(prefix => {
    const start = prefix + "-" + userId + "-";
    return entityId.startsWith(start) && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(entityId.slice(start.length));
  });
}
