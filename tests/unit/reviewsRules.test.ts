import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanComment,
  computeReviewStats,
  normalizeRating,
  ratingMatchesFilter,
  reviewMatches,
  sortToOrderByParam,
} from "../../lib/modules/reviews/rules";

test("avis : une note valide est un entier de 1 à 5", () => {
  assert.equal(normalizeRating(5), 5);
  assert.equal(normalizeRating("4"), 4);
  assert.equal(normalizeRating(3.4), 3);
  assert.equal(normalizeRating(0), null);
  assert.equal(normalizeRating(6), null);
  assert.equal(normalizeRating("abc"), null);
  assert.equal(normalizeRating(null), null);
});

test("avis : filtres positif / mitigé / négatif", () => {
  assert.equal(ratingMatchesFilter(5, "positive"), true);
  assert.equal(ratingMatchesFilter(4, "positive"), true);
  assert.equal(ratingMatchesFilter(3, "positive"), false);
  assert.equal(ratingMatchesFilter(3, "mixed"), true);
  assert.equal(ratingMatchesFilter(2, "negative"), true);
  assert.equal(ratingMatchesFilter(1, "negative"), true);
  assert.equal(ratingMatchesFilter(4, "negative"), false);
  assert.equal(ratingMatchesFilter(1, "all"), true);
});

test("avis : filtre par étoile exacte combiné au filtre global", () => {
  assert.equal(reviewMatches(4, "all", 4), true);
  assert.equal(reviewMatches(4, "all", 5), false);
  assert.equal(reviewMatches(3, "positive", 3), false);
  assert.equal(reviewMatches(2, "negative", null), true);
});

test("avis : statistiques réelles (moyenne, répartition, pourcentages)", () => {
  const stats = computeReviewStats({ 5: 80, 4: 24, 3: 12, 2: 7, 1: 5 });
  assert.equal(stats.total, 128);
  assert.equal(stats.average, 4.3);
  assert.equal(stats.distribution[5], 80);
  assert.equal(stats.percentages.positive, Math.round(((80 + 24) / 128) * 100));
  assert.equal(stats.percentages.mixed, Math.round((12 / 128) * 100));
  assert.equal(stats.percentages.negative, Math.round(((7 + 5) / 128) * 100));
});

test("avis : aucune statistique inventée quand il n'y a aucun avis", () => {
  const stats = computeReviewStats({});
  assert.equal(stats.total, 0);
  assert.equal(stats.average, 0);
  assert.equal(stats.percentages.positive, 0);
  assert.equal(stats.percentages.negative, 0);
});

test("avis : tri — récents par défaut, jamais un tri favorable caché", () => {
  assert.deepEqual(sortToOrderByParam("recent"), [{ createdAt: "desc" }]);
  assert.deepEqual(sortToOrderByParam("highest"), [{ rating: "desc" }, { createdAt: "desc" }]);
  assert.deepEqual(sortToOrderByParam("lowest"), [{ rating: "asc" }, { createdAt: "desc" }]);
});

test("avis : commentaire nettoyé (contrôles retirés, longueur bornée)", () => {
  assert.equal(cleanComment("  Bonjour\u0000 le monde  "), "Bonjour le monde");
  assert.equal(cleanComment("a".repeat(3000)).length, 2000);
  assert.equal(cleanComment(null), "");
});
