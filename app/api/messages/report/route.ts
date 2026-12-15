import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { reportMessage } from "@/lib/modules/messaging/messaging";

export const dynamic = "force-dynamic";

/** POST /api/messages/report { messageId, reason?, details? } */
export const POST = withApiRoute(async (req: NextRequest) => {
  const user = await getCurrentUser(req).catch(() => null);
  if (!user) throw unauthorizedError();
  await enforceRateLimit("reviewReport", req, user.id);

  const body = await req.json().catch(() => null);
  const result = await reportMessage(user.id, String(body?.messageId || ""), {
    reason: body?.reason,
    details: body?.details,
  });
  return NextResponse.json(result);
});
