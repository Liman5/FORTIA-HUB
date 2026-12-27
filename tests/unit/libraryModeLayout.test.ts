import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = readFileSync("components/learning/LibraryTools.tsx", "utf8");
const styles = readFileSync("components/learning/LibraryTools.module.css", "utf8");
test("the library modes use their own full-width segmented control, not the studio surface", () => {
  assert.match(source, /className=\{library\.modes\} role="group"/);
  assert.match(source, /\["En cours","Archives","Hors connexion"\]/);
  assert.match(source, /aria-pressed=\{mode===t\}/);
  assert.doesNotMatch(source, /className=\{s\.studio\}/);
  assert.match(styles, /\.modes\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)[^}]*width:100%/);
  assert.match(styles, /button\[aria-pressed=true\]/);
});
test("offline mode retains direct access and never renders a read button for non-ready copies", () => {
  assert.match(source, /href="\/offline-library\.html"/);
  assert.match(source, /r\.status==="ready"\?<button/);
  assert.match(source, /loadOfflineVideoUrl\(owner,r\.courseId,r\.lessonId,code\)/);
});
