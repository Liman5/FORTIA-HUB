import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/services/authSession";
import { getOrderById, getOrderForUser } from "@/lib/modules/payments/orders";
import { verifyReturnToken } from "@/lib/modules/payments/returnToken";
import { normalizeCurrency, toMinorUnits } from "@/lib/modules/payments/money";
import { getPaymentProvider } from "@/lib/modules/payments/providers";
import { fetchSaspayCheckoutSession } from "@/lib/modules/payments/providers/saspay";
import type { ParsedProviderEvent } from "@/lib/modules/payments/types";
import { handlePaymentWebhook } from "@/lib/modules/payments/webhooks";
import { syncPaymentSchema } from "@/lib/validation";
import { parseOrThrow } from "@/lib/validation/common";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { logger } from "@/lib/server/logger";

export const dynamic = "force-dynamic";

/**
 * POST /api/payments/sync
 * ------------------------------------------------------------
 * « Filet de sécurité » recommandé par SasPay : si le webhook n'arrive pas
 * (endpoint indisponible, réseau), on interroge directement SasPay sur les
 * sessions des paiements encore en attente de la commande.
 *
 * Sécurité :
 *   • commande limitée à son acheteur (getOrderForUser) ;
 *   • la session doit porter la metadata.paymentId du paiement ET le montant
 *     / devise exacts de la commande ;
 *   • seuls les statuts PAID / SUCCESS déclenchent la confirmation ;
 *   • la confirmation passe par le même traitement que le webhook
 *     (idempotence + droits + transaction en base).
 */
export const POST = withApiRoute(async (req: NextRequest) => {
  const body = parseOrThrow(syncPaymentSchema, await req.json().catch(() => null));

  const user = await getCurrentUser(req).catch(() => null);
  // Jeton signé du return_url : autorise la vérification de CETTE commande
  // même si le client revient sans cookie de session.
  const tokenValid = verifyReturnToken(body.orderId, body.token);
  if (!user && !tokenValid) throw unauthorizedError();

  await enforceRateLimit("checkout", req, user?.id || `retour:${body.orderId}`);

  const order = user
    ? await getOrderForUser(body.orderId, {
        userId: user.id,
        email: user.email,
        isAdmin: false,
      })
    : await getOrderById(body.orderId);

  const provider = getPaymentProvider("saspay");
  if (!provider || !provider.isConfigured()) {
    return NextResponse.json({ success: true, synced: 0, skipped: "provider_not_configured" });
  }

  const payments = await prisma.paymentTransaction.findMany({
    where: {
      orderId: order.id,
      provider: "saspay",
      status: "En_attente",
      providerRef: { not: null },
    },
    select: { id: true, providerRef: true, amountMinor: true, currency: true },
  });

  let synced = 0;

  for (const payment of payments) {
    const sessionId = String(payment.providerRef || "").trim();
    if (!sessionId) continue;

    const session = await fetchSaspayCheckoutSession(sessionId);
    if (!session) continue;

    // La session doit correspondre EXACTEMENT à ce paiement et à ce prix.
    if (String(session.metadata.paymentId || "") !== payment.id) continue;
    if (normalizeCurrency(session.currency) !== normalizeCurrency(payment.currency)) continue;
    if (toMinorUnits(session.amount, payment.currency) !== payment.amountMinor) continue;

    const paid =
      session.status.toUpperCase() === "PAID" ||
      session.transactionStatus.toUpperCase() === "SUCCESS";
    if (!paid) continue;

    const event: ParsedProviderEvent = {
      eventId: `checkout-session:${session.id}:success`,
      type: "payment_succeeded",
      providerRef: session.transactionReference || session.id,
      amountMinor: undefined,
      currency: payment.currency,
      paymentId: payment.id,
      metadata: session.metadata,
      raw: { source: "checkout-session-sync", session },
    };

    try {
      await handlePaymentWebhook("saspay", "", new Headers(), {
        event,
        paymentId: payment.id,
        skipAmountCheck: true,
      });
      synced += 1;
    } catch (error) {
      logger.warn("saspay.sync.confirm_failed", {
        paymentId: payment.id,
        message: (error as Error)?.message || "unknown",
      });
    }
  }

  logger.info("saspay.sync", {
    orderId: order.id,
    pendingPayments: payments.length,
    synced,
  });

  return NextResponse.json({ success: true, synced });
});
