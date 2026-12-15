// ============================================================
// FORTIA HUB — RÈGLES D'AVIS (fonctions pures, testables)
// ------------------------------------------------------------
// Aucune dépendance base de données ici : notations, filtres et
// statistiques peuvent être vérifiés unitairement.
// ============================================================

export type ReviewTargetType = "course" | "product";
export type ReviewFilter = "all" | "positive" | "mixed" | "negative";
export type ReviewSort = "recent" | "highest" | "lowest";

export const RATING_LABELS: Record<number, string> = {
  1: "Très insatisfait",
  2: "Insatisfait",
  3: "Moyen",
  4: "Satisfait",
  5: "Très satisfait",
};

export const MAX_COMMENT_LENGTH = 2000;
export const MAX_REPLY_LENGTH = 1500;

/** Note valide : entier de 1 à 5 (null sinon — jamais de note par défaut). */
export function normalizeRating(value: unknown): number | null {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  const rounded = Math.round(numeric);
  if (rounded < 1 || rounded > 5) return null;
  return rounded;
}

/** Un avis correspond-il au filtre positif / mitigé / négatif ? */
export function ratingMatchesFilter(rating: number, filter: ReviewFilter): boolean {
  if (filter === "positive") return rating >= 4;
  if (filter === "mixed") return rating === 3;
  if (filter === "negative") return rating <= 2;
  return true;
}

/** Filtre + éventuel filtre étoile exacte (1 à 5). */
export function reviewMatches(rating: number, filter: ReviewFilter, stars?: number | null): boolean {
  if (!ratingMatchesFilter(rating, filter)) return false;
  if (stars && stars >= 1 && stars <= 5) return rating === Math.round(stars);
  return true;
}

/** Tri demandé → paramètre Prisma (jamais un tri « favorable » caché). */
export function sortToOrderByParam(
  sort: ReviewSort
): Array<{ createdAt?: "desc"; rating?: "desc" | "asc" }> {
  if (sort === "highest") return [{ rating: "desc" }, { createdAt: "desc" }];
  if (sort === "lowest") return [{ rating: "asc" }, { createdAt: "desc" }];
  return [{ createdAt: "desc" }];
}

export interface ReviewStats {
  average: number;
  total: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
  percentages: { positive: number; mixed: number; negative: number };
}

/** Statistiques réelles à partir des compteurs par étoile (aucune fiction). */
export function computeReviewStats(counts: Record<number, number>): ReviewStats {
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let total = 0;
  let sum = 0;
  for (const star of [1, 2, 3, 4, 5] as const) {
    const count = Math.max(0, Math.floor(Number(counts?.[star]) || 0));
    distribution[star] = count;
    total += count;
    sum += count * star;
  }
  const average = total > 0 ? Math.round((sum / total) * 10) / 10 : 0;
  const positive = distribution[4] + distribution[5];
  const mixed = distribution[3];
  const negative = distribution[1] + distribution[2];
  const pct = (value: number) => (total > 0 ? Math.round((value / total) * 100) : 0);
  return {
    average,
    total,
    distribution,
    percentages: { positive: pct(positive), mixed: pct(mixed), negative: pct(negative) },
  };
}

/** Commentaire nettoyé (jamais de HTML : le rendu est du texte brut). */
export function cleanComment(value: unknown, max = MAX_COMMENT_LENGTH): string {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim()
    .slice(0, max);
}
