export const SEASONAL_EVENTS = ["off", "noel", "halloween", "1er-mai"] as const;
export type SeasonalEvent = (typeof SEASONAL_EVENTS)[number];

export interface SeasonalCampaign {
  enabled: boolean;
  event: SeasonalEvent;
  title: string;
  imageUrl: string;
  ctaHref: string;
  decorateNavbar: boolean;
  showHomeIntro: boolean;
}

export const CAMPAIGN_TITLE_LIMIT = 100;
export const CAMPAIGN_URL_LIMIT = 1000;
const INTERNAL_ORIGIN = "https://fortia.invalid";
const containsUnsafeUrlChar = (value: string) =>
  /\s|\\/.test(value) || Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code <= 31 || code === 127;
  });

export function isSeasonalEvent(value: unknown): value is SeasonalEvent {
  return typeof value === "string" && (SEASONAL_EVENTS as readonly string[]).includes(value);
}

/** Restrict clickable campaign destinations to same-site routes (never a redirect target). */
export function isCampaignInternalHref(value: string): boolean {
  if (!value.startsWith("/") || value.startsWith("//") || containsUnsafeUrlChar(value)) return false;
  try {
    const url = new URL(value, INTERNAL_ORIGIN);
    const path = decodeURIComponent(url.pathname);
    if (path.startsWith("//") || containsUnsafeUrlChar(path) || /%2f|%5c/i.test(path)) return false;
    return url.origin === INTERNAL_ORIGIN && !/^\/(?:api|admin|_next)(?:\/|$)/i.test(path);
  } catch { return false; }
}

/** Campaign offers can link to a catalogue or a single course/product fiche. */
export function isCampaignCtaHref(value: string): boolean {
  if (!isCampaignInternalHref(value)) return false;
  if (value === "/academy" || value === "/marketplace") return true;
  const match = /^\/(?:course|product)\/([^/?#]+)$/.exec(value);
  return !!match && !/[/\\?#%]/.test(decodeURIComponent(match[1])) && !/^\.\.?$/.test(decodeURIComponent(match[1]));
}

/** User-declared browser image URL. Never fetched by a server-side image proxy. */
export function isCampaignImageUrl(value: string): boolean {
  if (containsUnsafeUrlChar(value)) return false;
  if (value.startsWith("/")) return isCampaignInternalHref(value);
  if (!/^https:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}

export function normalizeSeasonalCampaign(value: unknown): SeasonalCampaign {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const event = isSeasonalEvent(source.event) ? source.event : "off";
  const title = typeof source.title === "string" ? source.title.trim() : "";
  const imageUrl = typeof source.imageUrl === "string" ? source.imageUrl.trim() : "";
  const ctaHref = typeof source.ctaHref === "string" ? source.ctaHref.trim() : "";
  return {
    enabled: source.enabled === true && event !== "off",
    event,
    title: title.slice(0, CAMPAIGN_TITLE_LIMIT),
    imageUrl: imageUrl.length <= CAMPAIGN_URL_LIMIT && isCampaignImageUrl(imageUrl) ? imageUrl : "",
    ctaHref: ctaHref.length <= CAMPAIGN_URL_LIMIT && isCampaignCtaHref(ctaHref) ? ctaHref : "",
    decorateNavbar: event !== "off" && source.decorateNavbar === true,
    showHomeIntro: event !== "off" && source.showHomeIntro === true,
  };
}

/** First launch only for an absent setting; explicit administrator choices always win. */
export function initialSeasonalCampaign(now = new Date()): SeasonalCampaign {
  const time = now.getTime();
  const inLaunchWindow = time >= Date.UTC(2026, 11, 20) && time < Date.UTC(2027, 0, 3);
  return normalizeSeasonalCampaign(inLaunchWindow ? { enabled: true, event: "noel", showHomeIntro: true } : null);
}
