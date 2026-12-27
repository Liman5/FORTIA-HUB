import test from "node:test";
import assert from "node:assert/strict";
import { fortiaMotif } from "../../lib/data/fortiaArtwork";
import { publicCatalogueName, toCourseItem, toProductItem } from "../../lib/data/explorer";

test("illustrations distinctes par métier et formats, avec repli", () => {
  assert.equal(fortiaMotif({ label: "IA & Technologie", slug: "ia-technologie" }), "chip");
  assert.equal(fortiaMotif({ label: "Modèles bureautiques", kind: "product", slug: "template_excel", format: "XLSX" }), "sheet");
  assert.equal(fortiaMotif({ label: "Comptabilité", slug: "finance-comptabilite" }), "calculator");
  assert.equal(fortiaMotif({ label: "Un texte", kind: "product", slug: "ebook", format: "PDF" }), "book");
  assert.equal(fortiaMotif({ label: "Une nouvelle catégorie", slug: "nouvelle-categorie" }), "layers");
});

test("le catalogue n’affiche pas d’email comme auteur ni de faux prix gratuit", () => {
  assert.equal(publicCatalogueName(["a@example.com", " Centre Fortia "], ""), "Centre Fortia");
  assert.equal(publicCatalogueName(["Ibrahim <a@example.com>"], "Formateur"), "Formateur");
  const course = toCourseItem({ id: "c", instructor: { name: "a@example.com" }, price: null });
  assert.equal(course.author, "Formateur Fortia Hub");
  assert.equal(course.isFree, false);
  assert.equal(course.priceAvailable, false);
  assert.equal(toCourseItem({ id: "c", price: 0 }).isFree, true);
});

test("la promotion affichée vient d’un prix initial réel et strictement supérieur", () => {
  assert.equal(toProductItem({ id: "p", type: "ebook", price: 3000, originalPrice: 4000 }).originalPrice, 4000);
  assert.equal(toProductItem({ id: "p", type: "ebook", price: 3000, originalPrice: 2000 }).originalPrice, undefined);
  assert.equal(toProductItem({ id: "p", type: "ebook", originalPrice: 2000 }).originalPrice, undefined);
});


test("invalid artwork metadata cannot crash the catalogue", () => {
  for (const raw of [null, 7, false, { label: "Formation" }, ["Formation"]]) {
    assert.equal(fortiaMotif({ label: raw as unknown as string, slug: raw as unknown as string, format: raw as unknown as string, kind: "course" }), "book");
  }
  assert.equal(fortiaMotif({ label: { name: "unexpected" } as unknown as string, slug: "marketing" }), "megaphone");
});
