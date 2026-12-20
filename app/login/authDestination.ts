const BASE = "https://fortia-auth.invalid";

export function safeAuthDestination(raw: string | null): string | null {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(raw)) return null;
  try {
    const url = new URL(raw, BASE);
    if (url.origin !== BASE || url.pathname.startsWith("//") || /^\/(?:login|register)(?:\/|$)/i.test(url.pathname)) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}
export function readAuthDestination(): string | null {
  return typeof window === "undefined" ? null : safeAuthDestination(new URLSearchParams(window.location.search).get("next"));
}
export function alternateAuthPath(route: "/login" | "/register", destination: string | null): string {
  return destination ? route + "?" + new URLSearchParams({ next: destination }).toString() : route;
}
