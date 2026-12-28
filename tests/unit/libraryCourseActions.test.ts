import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const source=readFileSync("components/learning/LibraryTools.tsx","utf8");
const css=readFileSync("components/learning/CourseActions.module.css","utf8");
const menu=source.slice(source.indexOf("export function CourseActions("));

test("course actions render a top-layer pop-up instead of expanding the card",()=>{
  assert.match(menu,/aria-haspopup="dialog"/);
  assert.match(menu,/panel\.showModal\(\)/);
  assert.match(menu,/<dialog ref=\{dialog\}/);
  assert.doesNotMatch(menu,/<details/);
  assert.match(css,/\.popup\{[^}]*position:fixed/);
  assert.match(css,/width:min\(18rem,calc\(100vw - 24px\)\)/);
});

test("menu preserves the course and offline actions and confirmation gates",()=>{
  for(const label of ["Continuer","Télécharger une leçon","Archiver","Restaurer","Supprimer les copies locales","Supprimer de ma biblioth\u00e8que"]){assert.ok(menu.includes(label),label);}
  assert.match(menu,/href=\{href\+"#offline"\}/);
  assert.match(menu,/state==="hidden"&&\(!confirm/);
  assert.match(menu,/prompt\("Saisissez le titre exact/);
  assert.match(menu,/confirm\("Retirer les copies de cet appareil/);
  assert.match(menu,/fetch\("\/api\/academy\/library"/);
  assert.match(menu,/onCancel=\{event=>\{event\.preventDefault\(\);close\(\);/);
});
