import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { listMessages, sendMessage } from "@/lib/modules/messaging/messaging";

export const dynamic = "force-dynamic";

/** GET /api/messages/conversations/[id]/messages?before=<iso>&limit=30 */
export const GET = withApiRoute(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const user = await getCurrentUser(req).catch(() => null);
    if (!user) throw unauthorizedError();

    const { id } = await context.params;
    const search = req.nextUrl.searchParams;
    const result = await listMessages(user.id, id, {
      before: search.get("before") || undefined,
      limit: Number(search.get("limit") || 30),
    });
    return NextResponse.json({
      success: true,
      data: { messages: result.messages, hasMore: result.hasMore,owner:user.id },
    },{headers:{"Cache-Control":"private,no-store"}});
  }
);

/** POST /api/messages/conversations/[id]/messages { body } */
export const POST = withApiRoute(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const user = await getCurrentUser(req).catch(() => null);
    if (!user) throw unauthorizedError();
    await enforceRateLimit("messaging", req, user.id);

    const { id } = await context.params;
    const payload = await req.json().catch(() => null);
    const message = await sendMessage(user.id, id, payload?.body, payload?.attachment);
    return NextResponse.json({ success: true, data: { message } });
  }
);
