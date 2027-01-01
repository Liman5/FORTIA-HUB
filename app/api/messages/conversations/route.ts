import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import {
  ensureDirectConversation,
  ensureLearnerConversation,
  ensureProductConversation,
  listConversations,
} from "@/lib/modules/messaging/messaging";

export const dynamic = "force-dynamic";

/**
 * GET /api/messages/conversations?role=learner|instructor|vendor|all&archived=1
 * Conversations privées du membre connecté (jamais celles d'un autre).
 */
export const GET = withApiRoute(async (req: NextRequest) => {
  const user = await getCurrentUser(req).catch(() => null);
  if (!user) throw unauthorizedError();

  const roleParam = req.nextUrl.searchParams.get("role");
  const role =
    roleParam === "instructor" || roleParam === "vendor" || roleParam === "professional" || roleParam === "learner"
      ? roleParam
      : "all";
  const archived = req.nextUrl.searchParams.get("archived") === "1";

  const conversations = await listConversations(user.id, { role, archived });
  return NextResponse.json({ success: true, data: { conversations,owner:user.id } },{headers:{"Cache-Control":"private,no-store"}});
});

/**
 * POST /api/messages/conversations  { courseId }  OU  { productId }
 * Ouvre (ou retrouve) la conversation privée :
 *   • courseId  → avec le formateur propriétaire de la formation
 *   • productId → avec le vendeur propriétaire du produit numérique
 * Ouvert à tout membre connecté (question avant achat comprise).
 */
export const POST = withApiRoute(async (req: NextRequest) => {
  const user = await getCurrentUser(req).catch(() => null);
  if (!user) throw unauthorizedError();
  await enforceRateLimit("messaging", req, user.id);

  const body = await req.json().catch(() => null);
  if (body?.userId) {
    // Discussion directe avec un membre (freelance, prestataire…)
    const result = await ensureDirectConversation(user.id, String(body.userId));
    return NextResponse.json({ success: true, conversationId: result.conversationId });
  }
  if (body?.productId) {
    const result = await ensureProductConversation(user.id, String(body.productId));
    return NextResponse.json({ success: true, conversationId: result.conversationId });
  }
  const result = await ensureLearnerConversation(user.id, String(body?.courseId || ""));
  return NextResponse.json({ success: true, conversationId: result.conversationId });
});
