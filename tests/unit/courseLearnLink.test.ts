import test from "node:test";
import assert from "node:assert/strict";
import { courseDetailHref, courseLearnHref } from "../../lib/data/courseLearnLink";

test("le lecteur utilise le slug encodé et la fiche garde sa propre page", () => {
  assert.equal(courseDetailHref({ id: "id", slug: "français & maths" }), "/course/fran%C3%A7ais%20%26%20maths");
  assert.equal(courseLearnHref({ id: "id", slug: "français & maths" }), "/course/fran%C3%A7ais%20%26%20maths/learn");
});

test("le lien d’une leçon garde la route de base et encode son identifiant", () => {
  assert.equal(courseLearnHref({ id: "id", slug: "" }, "leçon/2"), "/course/id/learn?lesson=le%C3%A7on%2F2");
  assert.equal(courseLearnHref({ id: "id" }, " "), "/course/id/learn");
});
