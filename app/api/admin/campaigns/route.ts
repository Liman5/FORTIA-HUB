import { NextRequest } from "next/server";
import { z } from "zod";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { settings } from "@/lib/data/campaigns";
import { readSettings, key, metrics } from "@/lib/server/campaigns";
import { campaignRevisionPattern, writeCampaignConfig } from "@/lib/server/campaignRevision";
import { invalidateResponseCache } from "@/lib/server/responseCache";
import { requireAdmin } from "@/lib/server/requireAdmin";
import { canWriteDomain, isReadOnlyAdmin } from "@/lib/server/adminRoles";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import {
  uploadToR2,
  listR2ObjectsDetailed,
  getPublicObjectUrl,
} from "@/lib/services/r2Storage";

const fail = (error: string, status = 400) =>
  Response.json({ error }, { status });
async function authorize(req: NextRequest) {
  const admin = await requireAdmin(req).catch(() => null);
  if (
    !admin ||
    isReadOnlyAdmin(admin.role) ||
    !canWriteDomain(admin.role, "content")
  )
    return fail("Accès refusé", 403);
  if (req.method !== "GET") {
    if (
      req.headers.get("sec-fetch-site") === "cross-site" ||
      req.headers.get("x-fortia") !== "campaigns"
    )
      return fail("Origine refusée", 403);
    try {
      await enforceRateLimit("adminSensitive", req, admin.id);
    } catch {
      return fail("Réessayez dans une minute", 429);
    }
  }
}
export async function GET(req: NextRequest) {
  const denied = await authorize(req);
  if (denied) return denied;
  if (req.nextUrl.searchParams.has("media")) {
    const keys = (await listR2ObjectsDetailed("site-media/")).map(
      (file) => file.key,
    );
    return Response.json({
      media: keys
        .filter((k) => /\.(webp|jpg|jpeg|png|mp4)$/i.test(k))
        .map((k) => getPublicObjectUrl(k)),
    });
  }
  const data = await readSettings();
  const rows = await prisma.platformConfig.findMany({
    where: { key: { startsWith: metrics } },
  });
  const stats = Object.fromEntries(
    rows.map((row) => {
      const { view, click, close } = row.value as Record<string, number>;
      return [row.key.slice(metrics.length), { view, click, close }];
    }),
  );
  return Response.json(
    { ...data, stats },
    { headers: { "Cache-Control": "no-store" } },
  );
}
export async function PUT(req: NextRequest) {
  const denied = await authorize(req);
  if (denied) return denied;
  const result = z
    .object({
      revision: z.union([z.literal(""), z.string().regex(campaignRevisionPattern), z.iso.datetime()]),
      config: settings,
    })
    .safeParse(await req.json().catch(() => null));
  if (!result.success)
    return fail(
      "Vérifiez les champs • " +
        result.error.issues[0].path.join(".") +
        " " +
        result.error.issues[0].message,
    );
  const { revision, config } = result.data;
  if (revision && !campaignRevisionPattern.test(revision))
    return fail("Rechargez la page pour utiliser le nouveau formulaire d’enregistrement.", 409);
  const [saved] = await prisma.$queryRaw<{ revision: string }[]>(
    writeCampaignConfig(config, revision),
  );
  if (!saved)
    return fail(
      "Une autre modification a été enregistrée. Rechargez la page.",
      409,
    );
  invalidateResponseCache(key);
  return Response.json({ revision: saved.revision });
}
export async function POST(req: NextRequest) {
  const denied = await authorize(req);
  if (denied) return denied;
  const length = Number(req.headers.get("content-length"));
  if (!length || length > 4000000) return fail("Fichier limité à 4 Mo");
  const input = Buffer.from(await req.arrayBuffer());
  if (input.length !== length) return fail("Fichier incomplet");
  const video = req.headers.get("content-type") === "video/mp4";
  let data: Buffer;
  if (video) {
    if (
      input.toString("ascii", 4, 8) !== "ftyp" ||
      !["isom", "mp41", "mp42", "avc1"].includes(
        input.toString("ascii", 8, 12),
      ) ||
      !input.includes(Buffer.from("moov")) ||
      !input.includes(Buffer.from("mdat"))
    )
      return fail("MP4 incompatible");
    data = input;
  } else {
    try {
      const source = sharp(input, { limitInputPixels: 25000000 });
      const meta = await source.metadata();
      if (!["png", "webp", "jpeg"].includes(meta.format))
        return fail("Formats acceptés : PNG, JPEG et WebP");
      data = await source.rotate().webp({ quality: 92 }).toBuffer();
    } catch {
      return fail("Image invalide ou trop grande");
    }
  }
  const file = await uploadToR2(
    "site-media",
    "campaigns",
    crypto.randomUUID() + (video ? ".mp4" : ".webp"),
    data,
    video ? "video/mp4" : "image/webp",
    true,
  );
  return Response.json({ url: file.url });
}
