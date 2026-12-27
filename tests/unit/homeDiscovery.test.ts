import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { toProductItem, toCourseItem } from "../../lib/data/explorer";
import { prepareHomeBanners } from "../../lib/data/homeBanners";
import { buildCategoryOptions } from "../../lib/data/courseCategories";

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

test("les destinations de découverte existent", () => {
  const routes = [
    "app/academy/categories/page.tsx",
    "app/marketplace/categories/page.tsx",
    "app/marketplace/ressources/page.tsx",
    "app/centres/page.tsx",
    "app/centres/[id]/page.tsx",
    "app/freelances/page.tsx",
    "app/freelances/[id]/page.tsx",
    "app/product/[slug]/page.tsx",
    "app/course/[slug]/page.tsx",
  ];
  for (const route of routes) {
    assert.ok(fs.existsSync(path.join(root, route)), "route manquante: " + route);
  }
});

test("l’accueil conserve plusieurs univers de découverte sans données de démonstration", () => {
  const source = read("components/pages/HomePage.tsx");
  for (const destination of ["/academy/categories", "/marketplace/categories", "/marketplace/ressources", "/centres", "/freelances", "/services", "/gratuit"]) {
    assert.ok(source.includes(destination), "destination manquante: " + destination);
  }
  assert.doesNotMatch(source, /FALLBACK_CENTERS|default-fortia-academy/);
});

test("les cartes pointent vers la fiche de leur type, avec slug encodé et ID de repli", () => {
  const product = toProductItem({ id: "ressource", title: "Ressource", slug: "modèle 2026" });
  const course = toCourseItem({ id: "cours public", title: "Apprendre" });
  assert.equal(product.href, "/product/mod%C3%A8le%202026");
  assert.equal(product.kind, "product");
  assert.equal(course.href, "/course/cours%20public");
  assert.equal(course.kind, "course");
});

test("une seule bannière par image et lien, dans l'ordre configuré", () => {
  const items = prepareHomeBanners([
    { id: "duplicat", title: "Duplicat", imageUrl: "https://example.org/cover", buttonLink: "/academy", displayOrder: 5 },
    { id: "inactif", title: "Inactif", imageUrl: "https://example.org/other", displayOrder: 0, isActive: false },
    { id: "active", title: "Formation", imageUrl: "https://example.org/cover", buttonLink: "/academy", displayOrder: 1, intervalMs: 4500, imagePosition: "20% 50%", animation: "slide" },
    { id: "autre-action", title: "Catalogue", imageUrl: "https://example.org/cover", buttonLink: "https://example.org/catalogue", linkTarget: "external", displayOrder: 2 },
  ]);
  assert.deepEqual(items.map((item) => item.id), ["active", "autre-action"]);
  assert.deepEqual(
    [items[0].href, items[0].interval, items[0].position, items[0].animation, items[1].external, items[1].href],
    ["/academy", 4500, "20% 50%", "slide", true, "https://example.org/catalogue"],
  );
});

test("un lien de bannière mal configuré laisse l’image sans navigation", () => {
  const slides = prepareHomeBanners([
    { id: "lien-invalide", title: "Bannière", imageUrl: "/banner.jpg", buttonLink: "javascript:alert(0)", linkTarget: "external" },
  ]);
  assert.equal(slides.length, 1);
  assert.equal(slides[0].href, undefined);
});


test("malformed category label is not passed as a React child", () => {
  const rows = [{ code: "astronomie", label: { text: "Astronomie" } }, { code: 42, label: "Invalid" }];
  const result = buildCategoryOptions([{ id: "c", category: "astronomie", title: "Astronomie" }], rows as unknown as Parameters<typeof buildCategoryOptions>[1]);
  assert.equal(result.find((category) => category.id === "astronomie")?.label, "astronomie");
  assert.ok(result.every((category) => typeof category.label === "string"));
});

test("managed banners precede editorial intro and keep their navigation", () => {
  const source = read("components/pages/HomePage.tsx");
  assert.ok(source.indexOf("<ManagedBanners slides={banners}") < source.indexOf("<HomeIntro />"));
  assert.match(source, /<AnimatePresence initial=\{false\} mode="wait">/);
  const slides = prepareHomeBanners([{id:"a", title:"Banner", imageUrl:"/banner.jpg", buttonLink: { invalid: true } as unknown as string}]);
  assert.equal(slides[0].href, undefined);
});

test("scrollbar visual indicators are hidden while horizontal scrolling survives", () => {
  const styles = read("app/globals.css");
  assert.match(styles, /\*\s*\{\s*scrollbar-width: none/);
  assert.match(styles, /\*::-webkit-scrollbar\s*\{\s*display: none/);
  const rail = read("components/pages/FortiaHome.module.css");
  assert.match(rail, /\.rail\s*\{[^}]*overflow-x: auto;[^}]*scrollbar-width: none;/);
  for (const css of ["components/campaign/Display.module.css", "components/catalogue.module.css", "components/professional/Professional.module.css", "components/services-agency.module.css", "components/vendor-workspace.module.css"]) {
    assert.doesNotMatch(read(css), /scrollbar-width:\s*thin/);
  }
});
