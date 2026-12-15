import { NextRequest, NextResponse } from "next/server";
import { AppError, withApiRoute } from "@/lib/server/errors";
import { requireAdmin } from "@/lib/server/requireAdmin";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import {
  adminModerateReview,
  adminResolveReport,
  listModerationReports,
  normalizeTargetType,
} from "@/lib/modules/reviews/reviews";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/reviews?status=open|all
 * Signalements d'avis et de messages (extrait figé uniquement : les
 * administrateurs n'accèdent jamais à toute la messagerie privée).
 */
export const GET = withApiRoute(async (req: NextRequest) => {
  const admin = await requireAdmin(req);
  if (!admin) throw new AppError(401, "ADMIN_REQUIRED", "Authentification administrateur requise.");

  const status = req.nextUrl.searchParams.get("status") === "all" ? "all" : "open";
  const reports = await listModerationReports(status);
  return NextResponse.json({ success: true, data: { reports } });
});

/**
 * PATCH /api/admin/reviews
 *  • { action: "hide"|"restore"|"delete", type: "course"|"product", reviewId }
 *  • { action: "resolve"|"dismiss", reportId, note? }
 * Un avis n'est jamais retiré parce qu'il est négatif : seule la modération
 * administrative décide, et chaque décision est journalisée dans les signalements.
 */
export const PATCH = withApiRoute(async (req: NextRequest) => {
  const admin = await requireAdmin(req);
  if (!admin) throw new AppError(401, "ADMIN_REQUIRED", "Authentification administrateur requise.");
  await enforceRateLimit("adminSensitive", req, admin.id);

  const body = await req.json().catch(() => null);
  const action = String(body?.action || "").trim().toLowerCase();

  if (action === "hide" || action === "restore" || action === "delete") {
    const type = normalizeTargetType(body?.type);
    const result = await adminModerateReview(admin.id, type, body?.reviewId, action);
    return NextResponse.json({ success: true, data: result });
  }

  if (action === "resolve" || action === "dismiss") {
    const result = await adminResolveReport(
      admin.id,
      body?.reportId,
      action === "resolve" ? "resolved" : "dismissed",
      body?.note
    );
    return NextResponse.json({ success: true, data: result });
  }

  throw new AppError(400, "INVALID_ACTION", "Action de modération inconnue.");
});
