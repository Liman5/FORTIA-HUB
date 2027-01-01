import {readPolicy} from "@/lib/modules/academy/pedagogy";
import {rateLimitPersistent} from "@/lib/server/rateLimit";
import { scryptSync,createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getLearnLessonKind, toSafeYoutubeEmbed } from "@/components/learning/learningModel";
import { prisma } from "@/lib/prisma";
import { assertCourseAccess } from "@/lib/modules/academy/progress";
import { getCurrentUser } from "@/lib/services/authSession";
import { getSignedDownloadUrl, probePrivateCourseMedia } from "@/lib/services/r2Storage";
import { parseStorageKey } from "@/lib/server/storageAccess";
import { requireAdmin } from "@/lib/server/requireAdmin";
import { boundedLessonMedia, isDirectExternalSupport, lessonMediaMatchesCourse } from "@/lib/data/lessonMediaStatus";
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
    where: { id: lessonId, chapter: { course: { moderationStatus:"ok" } } },
    select: {
      type: true, title: true, content: true, videoUrl: true, videoProtected: true, videoCodeHash: true,
      chapter: { select: { course: { select: { id: true, title: true, image:true, categoryLabel: true, price: true, isPublished: true, instructorId: true, centerId: true, center: { select: { ownerId: true } } } } } },
    },
  });
  if (!lesson) throw notFoundError("Leçon introuvable.");
  const course = lesson.chapter.course;
  const courseId = course.id;
  const access = await assertCourseAccess(user.id, courseId, course);
  const reference = lesson.videoUrl.trim();
  const kind = getLearnLessonKind(lesson.type, lesson.content, reference);
  if (!reference || (kind !== "video" && kind !== "audio" && kind !== "pdf")) throw notFoundError("Ce support n’est pas disponible.");

  const youtube = kind === "video" ? toSafeYoutubeEmbed(reference) : null;
  if (offline) {
    if(access.hybridEnrollmentId||access.pilotPaymentId)throw forbiddenError("Les supports protégés de test sont uniquement accessibles en ligne.");
    await enforceRateLimit("academyProgress", req, user.id);
    if ((await readPolicy(courseId)).offline===false || youtube) throw forbiddenError("Ce support ne peut pas être copié hors connexion.");
    if (lesson.videoProtected) {
      const body = await req.json().catch(() => null);
      const code = typeof body?.code === "string" ? body.code.trim() : "";
      if (!code || code.length > 200) throw new AppError(400, "OFFLINE_CODE_REQUIRED", "Saisissez le code fourni par le formateur.");
      if(await rateLimitPersistent("academy:offline:"+user.id+":"+courseId,10,60000))throw new AppError(429,"LIMIT","Réessayez dans une minute.");
 const hash=lesson.videoCodeHash.trim();const [,salt,stored]=hash.split(":");
 const expected=hash.startsWith("s1:")?stored:hash;
      if (!/^[a-f0-9]{64}$/i.test(expected)) {
        throw forbiddenError("La copie hors connexion n’est pas configurée pour cette vidéo.");
      }
      const digest = hash.startsWith("s1:")?scryptSync(code,salt,32):createHash("sha256").update(code).digest();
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
  if (parsed?.folder === "course-media") {
    // Resolve only the exact underlying course media, preserving storage authorization too.
    if (!lessonMediaMatchesCourse(parsed.entityId, {
      courseId, centerId: course.centerId, instructorId: course.instructorId, centerOwnerId: course.center?.ownerId,
    })) throw forbiddenError();
    const eligible = access.entitled || !!access.hybridEnrollmentId || !!access.enrollmentId || Number(course.price) === 0 || course.instructorId === user.id;
    if (!eligible && !await requireAdmin(req)) throw forbiddenError();
    let url: string;
    try {
      if (await probePrivateCourseMedia(key) === "missing") {
        throw new AppError(404, "LESSON_MEDIA_MISSING", "Le fichier de cette leçon est introuvable.");
      }
      url = await getSignedDownloadUrl(key, (access.hybridEnrollmentId||access.pilotPaymentId)?300:3600, kind === "pdf" ? { contentType: "application/pdf", disposition: "inline" } : undefined);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(503, "LESSON_MEDIA_UNREACHABLE", "Le stockage de la leçon ne répond pas pour le moment.");
    }
    return NextResponse.json({ success: true, owner:user.id, url, kind, courseId, title:lesson.title, courseTitle:course.title, cover:course.image, protected:lesson.videoProtected, offline: !access.hybridEnrollmentId&&!access.pilotPaymentId&&(await readPolicy(courseId)).offline!==false, expiresIn: (access.hybridEnrollmentId||access.pilotPaymentId)?300:3600 }, { headers: noStore });
  }
  // Older public media links remain readable; no untrusted URL is fetched on the server.
  if (external && Number(course.price)===0 && isDirectExternalSupport(external, kind, parsed?.folder)) {
    return NextResponse.json({ success: true, owner:user.id, url: external.href, kind, courseId, title:lesson.title, courseTitle:course.title, cover:course.image, protected:lesson.videoProtected, offline: kind === "video" }, { headers: noStore });
  }
  throw notFoundError("Lien du support indisponible.");
}

export const GET = withApiRoute((req: NextRequest) => boundedLessonMedia(() => resolveLessonMedia(req, false), () => new AppError(503, "LESSON_MEDIA_TIMEOUT", "Le chargement de la leçon prend trop de temps.")));
export const POST = withApiRoute((req: NextRequest) => resolveLessonMedia(req, true));
