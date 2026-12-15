import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import {
  getConversationDetail,
  setConversationArchived,
} from "@/lib/modules/messaging/messaging";

export const dynamic = "force-dynamic";

/** GET /api/messages/conversations/[id] — détail (participant uniquement). */
export const GET = withApiRoute(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const user = await getCurrentUser(req).catch(() => null);
    if (!user) throw unauthorizedError();

    const { id } = await context.params;
    const detail = await getConversationDetail(user.id, id);
    return NextResponse.json({ success: true, data: { conversation: detail } });
  }
);

/** PATCH /api/messages/conversations/[id] { archived } — archiver/désarchiver. */
export const PATCH = withApiRoute(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const user = await getCurrentUser(req).catch(() => null);
    if (!user) throw unauthorizedError();

    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const result = await setConversationArchived(user.id, id, !!body?.archived);
    return NextResponse.json({ success: true, archived: result.archived });
  }
);
