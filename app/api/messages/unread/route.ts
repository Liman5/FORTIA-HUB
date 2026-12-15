import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { unreadSummary } from "@/lib/modules/messaging/messaging";

export const dynamic = "force-dynamic";

/** GET /api/messages/unread — total des messages non lus (badge). */
export const GET = withApiRoute(async (req: NextRequest) => {
  const user = await getCurrentUser(req).catch(() => null);
  if (!user) throw unauthorizedError();

  const summary = await unreadSummary(user.id);
  return NextResponse.json({ success: true, data: summary });
});
