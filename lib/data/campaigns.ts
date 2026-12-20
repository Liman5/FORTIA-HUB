import { z } from "zod";
import { isCampaignImageUrl, isCampaignCtaHref } from "./seasonalCampaign";

export const pages: Record<string, string> = {
  "/": "Accueil",
  "/academy": "Formations",
  "/marketplace": "Produits numériques",
  "/services": "Services",
  "/library": "Bibliothèque",
  "/member": "Compte",
  "/campagne": "Promotion",
};
export const channels = [
  "Écrans de lancement",
  "Pop-up",
  "Décorations",
] as const;
export const themes = [
  "Normal",
  "Noël",
  "Nouvel An",
  "Halloween",
  "Fête du Travail",
  "Personnalisé",
] as const;
export const layouts = [
  "Découverte",
  "Boutique",
  "Formateur",
  "Créatrice",
  "Fêtes",
  "Affiche complète",
  "Bannière",
  "Carte",
  "Événement",
  "Sélection",
  "Annonce",
] as const;
export const frequencies = [
  "Session",
  "Jour",
  "Unique",
  "Intervalle",
  "Désactivé",
] as const;
export const audiences = [
  "Tous",
  "Visiteur",
  "Connecté",
  "Acheteur",
  "Vendeur",
  "Formateur",
] as const;
export const purposes = [
  "Formation",
  "Produit numérique",
  "Sélection",
  "Réduction",
  "Événement",
  "Annonce",
  "Nouveauté",
  "Offre limitée",
] as const;
export function target(path: string) {
  return Object.hasOwn(pages, path) || isCampaignCtaHref(path);
}
export function destination(path: string) {
  return (
    isCampaignImageUrl(path) &&
    (!path.startsWith("/") ||
      target(path.split(/[?#]/)[0]) ||
      /^\/(?:blog|service|vendorstore)\/[\w-]+$/.test(path))
  );
}
const color = z.string().regex(/^#[a-f\d]{6}$/i);
const number = (max: number, min = 0) => z.number().int().min(min).max(max);
const date = z.union([z.literal(""), z.iso.datetime()]);
const media = z
  .string()
  .max(1200)
  .refine((v) => !v || isCampaignImageUrl(v));
const align = z.enum(["left", "center", "right"]);
export const campaign = z
  .object({
    id: z.string().regex(/^[\w-]{1,64}$/),
    name: z.string().trim().min(1).max(100),
    channel: z.enum(channels),
    enabled: z.boolean(),
    start: date,
    end: date,
    priority: number(999),
    pages: z.array(z.string().max(300).refine(target)),
    audience: z.enum(audiences),
    theme: z.enum(themes),
    animated: z.boolean(),
    intensity: number(3, 1),
    frequency: z.enum(frequencies),
    interval: number(525600, 1),
    delay: number(600),
    layout: z.enum(layouts),
    purpose: z.enum(purposes),
    title: z.string().max(120),
    description: z.string().max(500),
    image: media,
    video: media,
    x: number(100),
    y: number(100),
    zoom: number(300, 100),
    background: color,
    foreground: color,
    accent: color,
    logo: z.boolean(),
    align,
    offset: number(60),
    duration: number(60, 1),
    countdown: z.boolean(),
    lightSkip: z.boolean(),
    button: z.boolean(),
    label: z.string().trim().min(1).max(50),
    radius: number(50),
    size: number(22, 12),
    position: align,
    href: z.string().max(1000).refine(destination),
    links: z
      .array(
        z.object({
          title: z.string().max(180),
          href: z.string().max(300).refine(isCampaignCtaHref),
        }),
      )
      .max(12),
  })
  .refine(
    (c) => !c.start || !c.end || Date.parse(c.start) < Date.parse(c.end),
    "Dates incohérentes",
  )
  .refine(
    (c) => !c.enabled || c.channel === channels[0] || c.pages.length > 0,
    "Choisissez une page",
  )
  .refine((c) => !c.video || /\.mp4$/i.test(c.video), "Vidéo MP4 uniquement")
  .refine(
    (c) => !c.enabled || c.channel !== channels[0] || !!c.image,
    "Image de lancement obligatoire",
  );
export type Campaign = z.infer<typeof campaign>;
export const settings = z
  .object({
    launch: z.boolean(),
    idle: number(1440, 1),
    limit: number(10, 1),
    items: z.array(campaign),
  })
  .refine((s) => new Set(s.items.map((c) => c.id)).size === s.items.length);
export type Settings = z.infer<typeof settings>;
export function defaults(): Settings {
  const items: Campaign[] = [
    [
      "Votre avenir commence ici.",
      "Explorez nos formations, nos produits numériques et nos services professionnels.",
    ],
    [
      "Créez. Vendez. Réussissez.",
      "Livres numériques, logiciels et modèles pour développer votre activité.",
    ],
    [
      "Votre savoir a de la valeur.",
      "Créez votre formation et gagnez un revenu en partageant vos compétences.",
    ],
    [
      "Transformez vos idées en opportunités.",
      "Trouvez les professionnels et les services pour lancer votre projet numérique.",
    ],
    [
      "De nouvelles opportunités.",
      "Célébrez la saison avec nos offres et nos événements.",
    ],
  ].map(([title, description], i) => ({
    id: "starter-" + i,
    name: layouts[i],
    channel: channels[0],
    enabled: !i,
    start: "",
    end: "",
    priority: 0,
    pages: ["/"],
    audience: "Tous",
    theme: i === 4 ? "Nouvel An" : "Normal",
    animated: true,
    intensity: 2,
    frequency: "Session",
    interval: 60,
    delay: 3,
    layout: layouts[i],
    purpose: "Annonce",
    title,
    description,
    image: "/fortia-banners/launch-" + (i + 1) + ".webp",
    video: "",
    x: 50,
    y: 32,
    zoom: 100,
    background: "#041b39",
    foreground: "#ffffff",
    accent: "#efbb54",
    logo: true,
    align: i === 4 ? "center" : i === 3 ? "right" : "left",
    offset: 0,
    duration: 5,
    countdown: true,
    lightSkip: false,
    button: true,
    label: "Découvrir",
    radius: i === 1 ? 5 : 28,
    size: 16,
    position: i === 4 ? "center" : i === 3 ? "right" : "left",
    href: "/",
    links: [],
  }));
  return { items, launch: true, idle: 30, limit: 1 };
}
export function status(c: Campaign, now: number) {
  if (!c.enabled || c.frequency === "Désactivé") return "Brouillon";
  if (c.end && Date.parse(c.end) <= now) return "Terminé";
  if (c.start && Date.parse(c.start) > now) return "Programmé";
  return "Actif";
}
export function eligible(
  s: Settings,
  path: string,
  roles: string[],
  now: number,
) {
  path = path === "/home" ? "/" : path;
  if (!target(path)) return [];
  return s.items
    .filter(
      (c) =>
        status(c, now) === "Actif" &&
        (c.channel === channels[0] ? s.launch : c.pages.includes(path)) &&
        (c.audience === "Tous" || roles.includes(c.audience)),
    )
    .sort((a, b) => b.priority - a.priority);
}
/** Only an actual decoration may claim the single slot in the header. */
export function headerDecoration(items: readonly Campaign[]): Campaign | undefined {
  return items.find((item) => item.channel === channels[2] && hasDecoration(item));
}

export function hasDecoration(item: Campaign): boolean {
  return item.theme !== "Normal" && (item.theme !== "Personnalisé" || !!item.image);
}

export function due(c: Campaign, seen: number, now: number) {
  if (!seen) return true;
  if (c.frequency === "Jour")
    return new Date(seen).toDateString() !== new Date(now).toDateString();
  return c.frequency === "Intervalle" && now - seen >= c.interval * 60000;
}
