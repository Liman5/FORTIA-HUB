import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { normalizeTargetType, reportReview } from "@/lib/modules/reviews/reviews";

export const dynamic = "force-dynamic";

/** POST /api/reviews/[id]/report { type, reason?, details? } */
export const POST = withApiRoute(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const user = await getCurrentUser(req).catch(() => null);
    if (!user) throw unauthorizedError();
    await enforceRateLimit("reviewReport", req, user.id);

    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const type = normalizeTargetType(body?.type);
    const result = await reportReview(
      { id: user.id, email: user.email, name: user.name || "" },
      type,
      id,
      { reason: body?.reason, details: body?.details }
    );
    return NextResponse.json(result);
  }
);
