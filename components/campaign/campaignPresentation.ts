export type EventName = "off" | "noel" | "halloween" | "1er-mai";
export const CAMPAIGN_PATH = "/campagne";
export const INTRO_DELAY_MS = 5000;

export const campaignLook = {
  off: { label: "Fortia Hub", title: "La sélection Fortia Hub", detail: "Des formations et des ressources pour avancer à votre rythme." },
  noel: { label: "Édition de fin d’année", title: "De nouvelles compétences sous le sapin", detail: "Profitez des fêtes pour découvrir une formation ou trouver la ressource qui vous fera avancer." },
  halloween: { label: "Édition Halloween", title: "Faites place à votre prochain projet", detail: "Des formations et des produits numériques, à découvrir à votre rythme." },
  "1er-mai": { label: "Édition du 1er mai", title: "Fêtons le travail et les savoir-faire", detail: "Une sélection pour apprendre, créer et faire grandir vos projets." },
} satisfies Record<EventName, { label: string; title: string; detail: string }>;

export function campaignSessionKey(campaign: { event: EventName; title: string; imageUrl: string; ctaHref: string; version?: string | number }) {
  const content = JSON.stringify([campaign.event, campaign.title, campaign.imageUrl, campaign.ctaHref, campaign.version ?? ""]);
  return "fortia-season-v1:" + content;
}

export function campaignCountdown(startedAt: number, now: number, reducedMotion: boolean): number {
  return reducedMotion ? 0 : Math.ceil(Math.min(INTRO_DELAY_MS, Math.max(0, startedAt + INTRO_DELAY_MS - now)) / 1000);
}

export function campaignTarget(href: string) {
  const match = /^\/(course|product)\/([^/?#\\]+)\/?$/.exec(href);
  if (!match) return null;
  try {
    const slug = decodeURIComponent(match[2]);
    if (!slug.trim() || slug.length > 180 || slug === "." || slug === ".." || Array.from(slug).some(character => "/\\?#".includes(character) || character.charCodeAt(0) < 32)) return null;
    return { kind: match[1] as "course" | "product", slug };
  } catch {
    return null;
  }
}
