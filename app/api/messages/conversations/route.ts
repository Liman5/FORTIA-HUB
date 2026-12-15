import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { ensureLearnerConversation, listConversations } from "@/lib/modules/messaging/messaging";

export const dynamic = "force-dynamic";

/**
 * GET /api/messages/conversations?role=learner|instructor|all&archived=1
 * Conversations privées du membre connecté (jamais celles d'un autre).
 */
export const GET = withApiRoute(async (req: NextRequest) => {
  const user = await getCurrentUser(req).catch(() => null);
  if (!user) throw unauthorizedError();

  const roleParam = req.nextUrl.searchParams.get("role");
  const role = roleParam === "instructor" || roleParam === "learner" ? roleParam : "all";
  const archived = req.nextUrl.searchParams.get("archived") === "1";

  const conversations = await listConversations(user.id, { role, archived });
  return NextResponse.json({ success: true, data: { conversations } });
});

/**
 * POST /api/messages/conversations  { courseId }
 * Ouvre (ou retrouve) la conversation apprenant ↔ formateur de la formation.
 * Refusé si l'apprenant n'a pas de droit d'accès valide.
 */
export const POST = withApiRoute(async (req: NextRequest) => {
  const user = await getCurrentUser(req).catch(() => null);
  if (!user) throw unauthorizedError();
  await enforceRateLimit("messaging", req, user.id);

  const body = await req.json().catch(() => null);
  const result = await ensureLearnerConversation(user.id, String(body?.courseId || ""));
  return NextResponse.json({ success: true, conversationId: result.conversationId });
});
