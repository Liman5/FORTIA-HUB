export type FortiaArtKind = "category" | "course" | "product";
export type FortiaMotif =
  | "chip" | "laptop" | "briefcase" | "megaphone" | "calculator" | "palette"
  | "sheet" | "video" | "book" | "calendar" | "code" | "languages"
  | "shop" | "camera" | "project" | "gift" | "pdf" | "slides"
  | "archive" | "headphones" | "template" | "layers" | "document" | "coin";

function normalize(value: unknown) {
  if (typeof value !== "string") return "";
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const formatRules: Array<[RegExp, FortiaMotif]> = [
  [/\b(templates? excel|xlsx?|xlsm|csv|spreadsheet|tableurs?)\b/, "sheet"],
  [/\b(pptx?|power point|powerpoint|pitch deck|presentation|slides)\b/, "slides"],
  [/\b(docx?|word|contrats?|contract|documents?)\b/, "document"],
  [/\b(ebooks?|e books?|livres?|epub|mobi)\b/, "book"],
  [/\b(audios?|mp3|wav|ogg|podcasts?|musique)\b/, "headphones"],
  [/\b(videos?|mp4|mov|montage|capcut)\b/, "video"],
  [/\b(zip|rar|7z|archive|premium pack)\b/, "archive"],
  [/\b(logiciels?|applications?|plugins?|software|app)\b/, "laptop"],
  [/\b(templates?|modeles?|notion|mockups?|presets?|canva template)\b/, "template"],
  [/\b(photo pack|photographie|photo|photos)\b/, "camera"],
  [/\b(prompts?|artificial intelligence)\b/, "chip"],
  [/\b(pdf|whitepaper|white paper)\b/, "pdf"],
];

const themeRules: Array<[RegExp, FortiaMotif]> = [
  [/\b(gratuit|gratuite|gratuits|gratuites|free)\b/, "gift"],
  [/\b(excel|tableur|bureautique|office|secretariat)\b/, "sheet"],
  [/\b(programmation|code|coding|dev|developpement web|dev web|dev mobile|software development)\b/, "code"],
  [/\b(ia|ai|intelligence artificielle|technologies?|prompts?)\b/, "chip"],
  [/\b(informatique|computers?|ordinateurs?|logiciels?)\b/, "laptop"],
  [/\b(cryptomonnaie|crypto|bitcoin|blockchain|web3)\b/, "coin"],
  [/\b(finance|finances|comptabilite|comptab|fiscalite|tresorerie)\b/, "calculator"],
  [/\b(marketing|publicite|communication|audience|reseaux sociaux)\b/, "megaphone"],
  [/\b(entrepreneuriat|entrepreneurship|business|entreprises?|startup|business plan)\b/, "briefcase"],
  [/\b(design|creation|graphique|canva|infographie|graphisme)\b/, "palette"],
  [/\b(video|videos|capcut|montage|cinema)\b/, "video"],
  [/\b(langues?|anglais|english|traduction)\b/, "languages"],
  [/\b(productivite|organisation|calendrier|taches)\b/, "calendar"],
  [/\b(commerce|marketplace|boutiques?|shopping|e commerce)\b/, "shop"],
  [/\b(photographie|photo|photos|photography)\b/, "camera"],
  [/\b(projets?|services?|freelances?|gestion de projets|checklists?)\b/, "project"],
  [/\b(developpement personnel|coaching|formation|formations|course|education|academy|academie|lectures?)\b/, "book"],
];

export function fortiaMotif({ label, slug, kind = "category", format }: {
  label: string; slug?: string | null; kind?: FortiaArtKind; format?: string | null;
}): FortiaMotif {
  const code = normalize(slug ?? "");
  const text = normalize(label);
  const file = normalize(format ?? "");
  if (kind === "product") {
    // A precise product type wins over a lossy file extension (e.g., EPUB/PDF ebook).
    const identified = formatRules.find(([rx]) => rx.test(code));
    if (identified) return identified[1];
    const fileMatch = formatRules.find(([rx]) => rx.test(file));
    if (fileMatch) return fileMatch[1];
  }
  for (const part of [code, text]) {
    const theme = themeRules.find(([rx]) => rx.test(part));
    if (theme) return theme[1];
    const type = formatRules.find(([rx]) => rx.test(part));
    if (type) return type[1];
  }
  return kind === "course" ? "book" : kind === "product" ? "document" : "layers";
}
