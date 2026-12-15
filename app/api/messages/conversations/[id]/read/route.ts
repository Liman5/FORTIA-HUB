import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { markConversationRead } from "@/lib/modules/messaging/messaging";

export const dynamic = "force-dynamic";

/** POST /api/messages/conversations/[id]/read — accusés de lecture. */
export const POST = withApiRoute(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const user = await getCurrentUser(req).catch(() => null);
    if (!user) throw unauthorizedError();

    const { id } = await context.params;
    const result = await markConversationRead(user.id, id);
    return NextResponse.json({ success: true, readAt: result.readAt });
  }
);
