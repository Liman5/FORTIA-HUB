import { NextRequest, NextResponse } from "next/server";
import { AppError, withApiRoute } from "@/lib/server/errors";
import { requireAdmin } from "@/lib/server/requireAdmin";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { getConversationForModeration } from "@/lib/modules/messaging/messaging";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/conversations/[id]
 * Consultation d'une conversation par la MODÉRATION, uniquement dans le cadre
 * d'un signalement (litige, arnaque, comportement abusif).
 * • Accès réservé aux administrateurs authentifiés.
 * • Chaque consultation est journalisée (traçabilité).
 * • Utilisée pour décider d'un avertissement, d'une suspension ou d'un gel
 *   des fonds du vendeur/formateur concerné.
 */
export const GET = withApiRoute(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const admin = await requireAdmin(req);
    if (!admin) throw new AppError(401, "ADMIN_REQUIRED", "Authentification administrateur requise.");
    await enforceRateLimit("adminSensitive", req, admin.id);

    const { id } = await context.params;
    const data = await getConversationForModeration(id);

    console.info("[ADMIN][CHAT] Consultation modération", {
      adminId: admin.id,
      conversationId: id,
      messages: data.messages.length,
      at: new Date().toISOString(),
    });

    return NextResponse.json({ success: true, data });
  }
);
