import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getLearnLessonKind, toSafeYoutubeEmbed } from "@/components/learning/learningModel";
import { prisma } from "@/lib/prisma";
import { assertCourseAccess } from "@/lib/modules/academy/progress";
import { getCurrentUser } from "@/lib/services/authSession";
import { getSignedDownloadUrl } from "@/lib/services/r2Storage";
import { canReadPrivateKey, getStorageActor, parseStorageKey } from "@/lib/server/storageAccess";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { AppError, forbiddenError, notFoundError, unauthorizedError, withApiRoute } from "@/lib/server/errors";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };

async function resolveLessonMedia(req: NextRequest, offline: boolean) {
  const user = await getCurrentUser(req).catch(() => null);
  if (!user) throw unauthorizedError();
  const lessonId = req.nextUrl.pathname.split("/").filter(Boolean).at(-1) || "";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(lessonId)) throw notFoundError("Leçon introuvable.");
  const lesson = await prisma.courseLesson.findFirst({
    where: { id: lessonId, chapter: { course: { isPublished: true } } },
    select: {
      type: true, content: true, videoUrl: true, videoProtected: true, videoCodeHash: true,
      chapter: { select: { courseId: true } },
    },
  });
  if (!lesson) throw notFoundError("Leçon introuvable.");
  const courseId = lesson.chapter.courseId;
  await assertCourseAccess(user.id, courseId);
  const reference = lesson.videoUrl.trim();
  const kind = getLearnLessonKind(lesson.type, lesson.content, reference);
  if (!reference || (kind !== "video" && kind !== "pdf")) throw notFoundError("Ce support n’est pas disponible.");

  const youtube = kind === "video" ? toSafeYoutubeEmbed(reference) : null;
  if (offline) {
    await enforceRateLimit("academyProgress", req, user.id);
    if (kind !== "video" || youtube) throw forbiddenError("Ce support ne peut pas être copié hors connexion.");
    if (lesson.videoProtected) {
      const body = await req.json().catch(() => null);
      const code = typeof body?.code === "string" ? body.code.trim() : "";
      if (!code || code.length > 200) throw new AppError(400, "OFFLINE_CODE_REQUIRED", "Saisissez le code fourni par le formateur.");
      const expected = lesson.videoCodeHash.trim();
      if (!/^[a-f0-9]{64}$/i.test(expected)) {
        throw forbiddenError("La copie hors connexion n’est pas configurée pour cette vidéo.");
      }
      const digest = createHash("sha256").update(code).digest();
      if (!timingSafeEqual(digest, Buffer.from(expected, "hex"))) {
        throw forbiddenError("Le code fourni ne permet pas cette copie.");
      }
    }
  }
  if (youtube) return NextResponse.json({ success: true, url: youtube, kind: "youtube", offline: false }, { headers: noStore });

  let external: URL | undefined;
  if (/^https?:\/\//i.test(reference)) {
    try { external = new URL(reference); } catch { throw notFoundError("Lien du support indisponible."); }
  }
  let key = reference.split("?")[0];
  if (external) {
    try { key = decodeURIComponent(external.pathname.replace(/^\/+/, "")); } catch { throw notFoundError("Lien du support indisponible."); }
  }

  const parsed = parseStorageKey(key);
  if (parsed) {
    // Resolve only the exact underlying course media, preserving storage authorization too.
    if (parsed.folder !== "course-media" || parsed.entityId !== courseId) throw forbiddenError();
    const actor = await getStorageActor(req);
    if (!actor || !(await canReadPrivateKey(actor, parsed))) throw forbiddenError();
    const url = await getSignedDownloadUrl(key, 3600, kind === "pdf" ? { contentType: "application/pdf", disposition: "inline" } : undefined);
    return NextResponse.json({ success: true, url, kind, offline: kind === "video", expiresIn: 3600 }, { headers: noStore });
  }
  // Older public media links remain readable; no untrusted URL is fetched on the server.
  if (external?.protocol === "https:" && !external.username && !external.password && ![...external.searchParams.keys()].some((field) => field.toLowerCase() === "x-amz-signature")) {
    return NextResponse.json({ success: true, url: external.href, kind, offline: kind === "video" }, { headers: noStore });
  }
  throw notFoundError("Lien du support indisponible.");
}

export const GET = withApiRoute((req: NextRequest) => resolveLessonMedia(req, false));
export const POST = withApiRoute((req: NextRequest) => resolveLessonMedia(req, true));
