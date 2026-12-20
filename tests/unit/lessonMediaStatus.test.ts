import assert from "node:assert/strict";
import { test } from "node:test";
import { boundedLessonMedia, isDirectExternalSupport, lessonMediaNotice, lessonMediaMatchesCourse } from "../../lib/data/lessonMediaStatus";

test("video absent is different from storage timeout and never prints 504", () => {
  assert.equal(lessonMediaNotice("video", 404).title, "Vidéo indisponible");
  assert.equal(lessonMediaNotice("video", 404).retry, false);
  assert.equal(lessonMediaNotice("video", 504).retry, true);
  assert.doesNotMatch(lessonMediaNotice("video", 504).detail, /504/);
  assert.equal(lessonMediaNotice("pdf", 403).retry, false);
});

test("the renderer only accepts direct HTTPS supports without signed links or private folders", () => {
  assert.ok(isDirectExternalSupport(new URL("https://demo.test/movies/intro/file.mp4"), "video", "movies"));
  assert.ok(isDirectExternalSupport(new URL("https://demo.test/docs/file.pdf"), "pdf"));
  assert.equal(isDirectExternalSupport(new URL("https://demo.test/product-files/item/file.mp4"), "video", "product-files"), false);
  assert.equal(isDirectExternalSupport(new URL("https://private.r2.cloudflarestorage.com/file.mp4"), "video"), false);
  assert.equal(isDirectExternalSupport(new URL("https://demo.test/file.mp4?X-Amz-Signature=dummy"), "video"), false);
});

test("delayed gateway work is bounded while ordinary quick responses pass through", async () => {
  assert.equal(await boundedLessonMedia(async () => "ok", () => new Error("delay"), 50), "ok");
  await assert.rejects(boundedLessonMedia(() => new Promise(() => {}), () => new Error("delay"), 10), /delay/);
});

test("DB-bound center uploads must still belong to the course instructor", () => {
  const owned = { courseId: "course-1", centerId: "center-1", instructorId: "teacher-1", centerOwnerId: "teacher-1" };
  assert.equal(lessonMediaMatchesCourse("course-1", owned), true);
  assert.equal(lessonMediaMatchesCourse("center-1", owned), true);
  assert.equal(lessonMediaMatchesCourse("different-center", owned), false);
  assert.equal(lessonMediaMatchesCourse("center-1", { ...owned, centerOwnerId: "different-owner" }), false);
  assert.equal(lessonMediaMatchesCourse("center-1", { ...owned, instructorId: null }), false);
  assert.equal(lessonMediaMatchesCourse("teacher-1", owned), false);
});
