import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/services/authSession";
import {
  deleteFromR2, existsInR2, getSignedDownloadUrl, getSizedPrivateUploadUrl,
  studioHead,isPrivateBucketConfigured, probePrivatePreviewMedia, readBoundedPrivateObject, uploadToR2,
} from "@/lib/services/r2Storage";
import { markStorageObjectDeleted, recordStorageObject } from "@/lib/server/storageInventory";
import { rateLimitPersistent } from "@/lib/server/rateLimit";
import { validateMp4Preview } from "@/lib/server/mp4Preview";
import {
  COURSE_PREVIEW_MAX_BYTES, COURSE_PREVIEW_MEDIA, COURSE_PREVIEW_FILENAME,
  COURSE_PREVIEW_STAGING, canShowPublicPreview, previewMediaKey, previewUploadKey, validPreviewId,
} from "@/lib/data/coursePreviewPolicy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ courseId: string }> };
const headers = { "Cache-Control": "private, no-store" };
const reply = (data: Record<string, unknown>, status = 200) => NextResponse.json(data, { status, headers });
const missing = () => reply({ error: "Démo introuvable." }, 404);
const mediaNotReady = () => reply({ error: "Le stockage privé des vidéos est indisponible." }, 503);

async function getCourse(courseId: string) {
  return prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, instructorId: true, isPublished: true, moderationStatus: true,
      center: { select: { ownerId: true, status: true } } },
  });
}

type PreviewCourse = NonNullable<Awaited<ReturnType<typeof getCourse>>>;
function ownsCourse(course: PreviewCourse, accountId: string) {
  return Boolean(accountId && (course.instructorId === accountId || course.center?.ownerId === accountId));
}

export async function GET(request: NextRequest, context: Context) {
  const { courseId } = await context.params;
  if (!validPreviewId(courseId)) return missing();
  try {
    const course = await getCourse(courseId);
    if (!course) return missing();
    if (request.nextUrl.searchParams.get("edit") === "1") {
      const user = await getCurrentUser(request);
      if (!user || !ownsCourse(course, user.id)) return missing();
      if (!isPrivateBucketConfigured()) return mediaNotReady();
    } else if (!canShowPublicPreview(course) || !isPrivateBucketConfigured()) return missing();

    const version=await prisma.platformConfig.findUnique({where:{key:"academy:demo:"+courseId}});
 if(version){const key=String(version.value);if(!key||!key.startsWith("course-media/"))return missing();await studioHead(key);return reply({url:await getSignedDownloadUrl(key,600,{contentType:"video/mp4",disposition:"inline"})})}
 const key = previewMediaKey(courseId);
    if (!await probePrivatePreviewMedia(key)) return missing();
    const url = await getSignedDownloadUrl(key, 600, { contentType: "video/mp4", disposition: "inline" });
    return reply({ url });
  } catch {
    return reply({ error: "La démo est temporairement indisponible." }, 503);
  }
}

export async function POST(request: NextRequest, context: Context) {
  const { courseId } = await context.params;
  if (!validPreviewId(courseId)) return missing();
  try {
    const user = await getCurrentUser(request);
    if (!user) return reply({ error: "Connectez-vous pour gérer cette démo." }, 401);
    const course = await getCourse(courseId);
    if (!course || !ownsCourse(course, user.id)) return missing();
    if (course.moderationStatus !== "ok" || (course.center && course.center.status !== "active")) {
      return reply({ error: "Le cours ou le centre doit être actif pour modifier sa démo." }, 403);
    }
    if (!isPrivateBucketConfigured()) return mediaNotReady();

    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return reply({ error: "Données invalides." }, 400);
    const { action, size, ticket } = body as { action?: unknown; size?: unknown; ticket?: unknown };
    if (action !== "prepare" && action !== "verify" && action !== "remove") {
      return reply({ error: "Action inconnue." }, 400);
    }
    if (await rateLimitPersistent("course-preview:" + action + ":" + user.id, 8, 60_000)) {
      return reply({ error: "Trop de tentatives. Réessayez dans une minute." }, 429);
    }
    if (action === "prepare") {
      if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 128 || size > COURSE_PREVIEW_MAX_BYTES) {
        return reply({ error: "Choisissez un fichier MP4 de 30 Mo maximum." }, 400);
      }
      const uploadTicket = randomUUID();
      const key = previewUploadKey(courseId, uploadTicket);
      const uploadUrl = await getSizedPrivateUploadUrl(key, "video/mp4", size);
      await recordStorageObject({ key, folder: COURSE_PREVIEW_STAGING, entityId: courseId, size, contentType: "video/mp4" });
      return reply({ ticket: uploadTicket, uploadUrl });
    }
    if (action === "remove") {
      await deleteFromR2(previewMediaKey(courseId));
      return reply({ success: true });
    }
    if (typeof ticket !== "string" || !validPreviewId(ticket)) {
      return reply({ error: "L’import est invalide. Recommencez." }, 400);
    }

    const key = previewUploadKey(courseId, ticket);
    if (!await existsInR2(key)) return reply({ error: "Le fichier n’a pas été reçu." }, 404);
    try {
      const bytes = await readBoundedPrivateObject(key, COURSE_PREVIEW_MAX_BYTES, request.signal);
      if (!bytes) return reply({ error: "Le fichier est vide ou dépasse 30 Mo." }, 422);
      let seconds: number;
      try { ({ seconds } = validateMp4Preview(bytes)); }
      catch (error) { return reply({ error: error instanceof Error ? error.message : "MP4 non valide." }, 422); }

      // Promote only the byte sequence that was actually validated. A later PUT to
      // staging cannot modify the published object or reuse a full lesson key.
      await uploadToR2(COURSE_PREVIEW_MEDIA, courseId, COURSE_PREVIEW_FILENAME, bytes, "video/mp4");
      const url = await getSignedDownloadUrl(previewMediaKey(courseId), 600, { contentType: "video/mp4", disposition: "inline" });
      return reply({ success: true, seconds, url });
    } finally {
      // The inventory sweep also catches abandoned uploads or interruptions.
      try { await deleteFromR2(key); await markStorageObjectDeleted(key); } catch {}
    }
  } catch {
    return reply({ error: "Le stockage vidéo n’a pas répondu. Réessayez." }, 503);
  }
}
