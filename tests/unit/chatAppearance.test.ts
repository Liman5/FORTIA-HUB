import { test } from "node:test";
import assert from "node:assert/strict";
import { CHAT_THEMES, matchesChatSearch, parseChatTheme } from "../../components/messaging/chatAppearanceModel";

test("les quatre thèmes n'acceptent que leurs identifiants", () => {
  for (const { value } of CHAT_THEMES) assert.equal(parseChatTheme(value), value);
  for (const invalid of [null, "dark", "", 3, {}, "__proto__"]) assert.equal(parseChatTheme(invalid), undefined);
});

test("la recherche ignore accents, casse et espaces répétés", () => {
  assert.ok(matchesChatSearch("  ALAIN   CERtifie  ", "Alain", "Formation certifiée", "Prochaine séance"));
  assert.ok(matchesChatSearch("école", "Ecole du numérique"));
  assert.ok(!matchesChatSearch("école anglais", "École du numérique", "Session espagnol"));
});

test("la recherche vide conserve toutes les conversations même sans aperçu", () => {
  assert.ok(matchesChatSearch("  ", undefined, null, " "));
  assert.ok(!matchesChatSearch("dossier", undefined, null));
});
