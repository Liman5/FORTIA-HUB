import { test } from "node:test";
import assert from "node:assert/strict";
import { getLearnLessonKind, resolveInitialLesson, toSafeYoutubeEmbed, type LearnLesson } from "../../components/learning/learningModel";

const lesson = (id: string): LearnLesson => ({ id, title: id, duration: "", kind: "video", content: "", hasMedia: true, videoProtected: false });

test("le lien partagé et le dernier emplacement ne sélectionnent que des leçons du cours", () => {
  const published = [lesson("a"), lesson("b"), lesson("c")];
  assert.equal(resolveInitialLesson(published, "c", "b", ["a"]), "c");
  assert.equal(resolveInitialLesson(published, "d", "b", ["a"]), "b");
  assert.equal(resolveInitialLesson(published, "d", "x", ["a"]), "b");
  assert.equal(resolveInitialLesson([], "a", "b", []), "");
});

test("les articles, PDF et quiz restent distincts dans le lecteur", () => {
  assert.equal(getLearnLessonKind("article", "PDF", "legacy"), "pdf");
  assert.equal(getLearnLessonKind("article", "", "sample.pdf?x=1"), "pdf");
  assert.equal(getLearnLessonKind("article", "Texte", ""), "article");
  assert.equal(getLearnLessonKind("quiz", "", ""), "quiz");
});

test("les embeds vidéo utilisent uniquement des formats YouTube HTTPS reconnus", () => {
  const safe = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ";
  assert.equal(toSafeYoutubeEmbed("https://youtu.be/dQw4w9WgXcQ"), safe);
  assert.equal(toSafeYoutubeEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), safe);
  assert.equal(toSafeYoutubeEmbed("https://other.example/embed/dQw4w9WgXcQ"), null);
  assert.equal(toSafeYoutubeEmbed("http://youtu.be/dQw4w9WgXcQ"), null);
});
