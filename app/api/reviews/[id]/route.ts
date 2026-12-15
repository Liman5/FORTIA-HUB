import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import {
  deleteOwnReview,
  normalizeTargetType,
  replyToReview,
} from "@/lib/modules/reviews/reviews";

export const dynamic = "force-dynamic";

/** DELETE /api/reviews/[id]?type=course|product — supprime SON propre avis. */
export const DELETE = withApiRoute(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const user = await getCurrentUser(req).catch(() => null);
    if (!user) throw unauthorizedError();
    await enforceRateLimit("reviewWrite", req, user.id);

    const { id } = await context.params;
    const type = normalizeTargetType(req.nextUrl.searchParams.get("type"));
    const result = await deleteOwnReview(
      { id: user.id, email: user.email, name: user.name || "" },
      type,
      id
    );
    return NextResponse.json({ success: true, data: result });
  }
);

/**
 * PATCH /api/reviews/[id] { type, reply } — réponse publique du formateur /
 * vendeur PROPRIÉTAIRE du contenu (jamais un tiers, jamais la suppression).
 */
export const PATCH = withApiRoute(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const user = await getCurrentUser(req).catch(() => null);
    if (!user) throw unauthorizedError();
    await enforceRateLimit("reviewWrite", req, user.id);

    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const type = normalizeTargetType(body?.type);
    const result = await replyToReview(
      { id: user.id, email: user.email, name: user.name || "" },
      type,
      id,
      body?.reply
    );
    return NextResponse.json({ success: true, data: result });
  }
);
