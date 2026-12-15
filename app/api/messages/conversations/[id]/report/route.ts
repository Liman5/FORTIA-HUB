import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { reportConversation } from "@/lib/modules/messaging/messaging";
import { sendEmail } from "@/lib/services/email";

export const dynamic = "force-dynamic";

/**
 * POST /api/messages/conversations/[id]/report
 * Body : { reason, details, attachments?: string[] }
 * Signale la conversation (litige, arnaque, comportement abusif…). Les
 * captures d'écran jointes sont conservées pour la modération ; l'auteur
 * reçoit un e-mail de confirmation (si Resend est configuré).
 */
export const POST = withApiRoute(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const user = await getCurrentUser(req).catch(() => null);
    if (!user) throw unauthorizedError();
    await enforceRateLimit("reviewReport", req, user.id);

    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const result = await reportConversation(user.id, id, {
      reason: body?.reason,
      details: body?.details,
      attachments: body?.attachments,
    });

    const reference = result.reportId.slice(0, 8).toUpperCase();
    await sendEmail({
      to: user.email,
      subject: `Signalement reçu — dossier ${reference}`,
      html: `
        <div style="font-family:Arial,sans-serif;color:#021231">
          <h2 style="color:#011D46">Votre signalement a bien été reçu</h2>
          <p>Bonjour ${user.name || ""},</p>
          <p>Nous avons bien reçu votre signalement (dossier <strong>${reference}</strong>).
          Notre équipe de modération va l'examiner et prendre les mesures nécessaires
          (avertissement, suspension de la boutique ou gel des fonds en cas de litige).</p>
          <p>Pour votre sécurité, effectuez toujours vos paiements <strong>sur FORTIA HUB</strong> :
          toute transaction conclue en dehors de la plateforme (WhatsApp, réseaux sociaux,
          lien externe) ne peut pas être protégée.</p>
          <p style="color:#64748b;font-size:12px">Cet e-mail est automatique — merci de ne pas y répondre.</p>
        </div>
      `,
    }).catch(() => false);

    return NextResponse.json({
      success: true,
      reportId: result.reportId,
      duplicate: result.duplicate,
      reference,
    });
  }
);
