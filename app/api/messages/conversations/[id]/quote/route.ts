import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { createChatQuote } from "@/lib/modules/messaging/messaging";

export const dynamic = "force-dynamic";

/**
 * POST /api/messages/conversations/[id]/quote
 * Body : { targetType: "course"|"product", targetId, discountPercent? | finalPriceUsd? }
 * Réservé au formateur / vendeur du fil : établit un devis (facture) sur un
 * contenu qu'il possède. Le client le règle ensuite directement dans le chat.
 */
export const POST = withApiRoute(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const user = await getCurrentUser(req).catch(() => null);
    if (!user) throw unauthorizedError();
    await enforceRateLimit("messaging", req, user.id);

    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const result = await createChatQuote(user.id, id, {
      targetType: body?.targetType,
      targetId: body?.targetId,
      discountPercent: body?.discountPercent,
      finalPriceUsd: body?.finalPriceUsd,
    });
    return NextResponse.json({ success: true, data: result });
  }
);
