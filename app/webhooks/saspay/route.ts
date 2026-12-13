// ============================================================
// FORTIA HUB — POINT DE RÉCEPTION DES WEBHOOKS SASPAY
// ------------------------------------------------------------
// URL à déclarer dans le tableau de bord SasPay
// (Développeur → Webhooks → Créer un point de réception) :
//   https://fortiahub.com/webhooks/saspay
//
// Flux :
//   1. la signature est vérifiée par l'adaptateur SasPay
//      (X-Webhook-Timestamp + X-Webhook-Signature, HMAC-SHA256 sur le
//      corps BRUT, anti-rejeu 300 s) ;
//   2. l'événement est rapproché d'un paiement en attente :
//      metadata.paymentId → référence fournisseur → statut de session
//      SasPay (transaction_id) ;
//   3. le traitement commun `handlePaymentWebhook` enregistre l'événement
//      (idempotence) et confirme la commande SI le montant correspond.
//      Aucun accès n'est accordé sans confirmation vérifiée.
// ============================================================

import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { paymentErrorResponse } from "@/lib/modules/payments/http";
import { sameAmount, normalizeCurrency, toMinorUnits } from "@/lib/modules/payments/money";
import { findPaymentByProviderRef } from "@/lib/modules/payments/payments";
import { getPaymentProvider } from "@/lib/modules/payments/providers";
import { fetchSaspayCheckoutStatus } from "@/lib/modules/payments/providers/saspay";
import type { ParsedProviderEvent } from "@/lib/modules/payments/types";
import { handlePaymentWebhook } from "@/lib/modules/payments/webhooks";
import { logger } from "@/lib/server/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const PROVIDER_CODE = "saspay";
/** Nombre maximum de sessions interrogées lors du rapprochement. */
const MAX_SESSION_LOOKUPS = 15;

function dataOf(event: ParsedProviderEvent): Record<string, unknown> {
  const raw = event.raw as { data?: unknown } | undefined;
  return raw && raw.data && typeof raw.data === "object"
    ? (raw.data as Record<string, unknown>)
    : {};
}

interface PaymentCandidate {
  id: string;
  providerRef: string | null;
  amountMinor: number;
  currency: string;
  gatewayResponse: unknown;
}

function toCandidate(row: PaymentCandidate): PaymentCandidate {
  return row;
}

async function findSaspayPaymentById(id: string): Promise<PaymentCandidate | null> {
  const row = await prisma.paymentTransaction.findUnique({
    where: { id },
    select: {
      id: true,
      provider: true,
      providerRef: true,
      amountMinor: true,
      currency: true,
      gatewayResponse: true,
    },
  });
  return row && row.provider === PROVIDER_CODE ? toCandidate(row) : null;
}

/**
 * Retrouve le paiement interne correspondant à l'événement SasPay.
 * 1) `metadata.paymentId` (SasPay propage la metadata de la session) ;
 * 2) référence fournisseur ;
 * 3) statut des sessions en attente → `transaction_id` reçu.
 */
async function resolvePayment(event: ParsedProviderEvent): Promise<PaymentCandidate | undefined> {
  if (event.type === "ignored") return undefined;

  if (event.paymentId) {
    const byMetadata = await findSaspayPaymentById(event.paymentId);
    if (byMetadata) return byMetadata;
  }

  const data = dataOf(event);
  const references = [
    event.providerRef,
    String(data.reference || ""),
    String(data.id || ""),
  ].filter(Boolean);

  for (const reference of references) {
    const payment = await findPaymentByProviderRef(PROVIDER_CODE, reference);
    if (payment && payment.provider === PROVIDER_CODE) return toCandidate(payment);
  }

  const transactionId = String(data.id || "").trim();
  if (!transactionId) return undefined;

  const candidates = await prisma.paymentTransaction.findMany({
    where: { provider: PROVIDER_CODE, status: "En_attente", providerRef: { not: "" } },
    orderBy: { createdAt: "desc" },
    take: MAX_SESSION_LOOKUPS,
    select: {
      id: true,
      providerRef: true,
      amountMinor: true,
      currency: true,
      gatewayResponse: true,
    },
  });

  for (const candidate of candidates) {
    // SasPay convertit la devise au paiement (USD → XOF) : l'égalité stricte
    // ne vaut que si la devise de l'événement est celle de la commande.
    if (
      event.amountMinor !== undefined &&
      event.currency &&
      normalizeCurrency(event.currency) === normalizeCurrency(candidate.currency) &&
      !sameAmount(event.amountMinor, event.currency, candidate.amountMinor, candidate.currency)
    ) {
      continue;
    }
    if (!candidate.providerRef) continue;
    const status = await fetchSaspayCheckoutStatus(candidate.providerRef);
    if (status && status.transactionId && status.transactionId === transactionId) {
      return toCandidate(candidate);
    }
  }

  return undefined;
}

/**
 * La session SasPay a-t-elle bien été créée par le serveur pour CE paiement,
 * au montant et à la devise de la commande ? (preuve locale, non falsifiable :
 * `gatewayResponse` est écrit par notre serveur, la metadata est signée).
 */
function sessionMatchesPayment(payment: PaymentCandidate): boolean {
  const gateway = (payment.gatewayResponse || {}) as Record<string, unknown>;
  const metadata = (
    gateway.metadata && typeof gateway.metadata === "object" ? gateway.metadata : {}
  ) as Record<string, unknown>;

  if (String(metadata.paymentId || "") !== payment.id) return false;
  if (normalizeCurrency(String(gateway.currency || "")) !== normalizeCurrency(payment.currency)) {
    return false;
  }
  return toMinorUnits(gateway.amount, payment.currency) === payment.amountMinor;
}


/**
 * POST /webhooks/saspay
 * Corps BRUT obligatoire : la signature porte sur les octets exacts reçus.
 */
export async function POST(req: NextRequest) {
  const provider = getPaymentProvider(PROVIDER_CODE);

  if (!provider) {
    logger.error("saspay.webhook.provider_missing");
    return NextResponse.json(
      { success: false, error: { code: "PROVIDER_UNKNOWN", message: "Fournisseur SasPay inconnu." } },
      { status: 503 }
    );
  }
  if (!provider.isConfigured()) {
    logger.error("saspay.webhook.not_configured");
    return NextResponse.json(
      {
        success: false,
        error: { code: "WEBHOOK_NOT_CONFIGURED", message: "Webhook SasPay non configuré sur le serveur." },
      },
      { status: 503 }
    );
  }

  const rawBody = await req.text();

  // Signature + horodatage vérifiés par l'adaptateur (une seule fois).
  let event: ParsedProviderEvent;
  try {
    event = await provider.verifyWebhook(rawBody, req.headers);
  } catch (error) {
    const code = (error as { code?: string })?.code || "WEBHOOK_REJECTED";
    const status = Number((error as { status?: number })?.status) || 400;
    logger.warn("saspay.webhook.rejected", { code, status });

    // Trace en base SANS le corps (diagnostic des livraisons refusées) :
    // l'empreinte évite un doublon par tentative de SasPay.
    const fingerprint = createHash("sha256").update(rawBody).digest("hex").slice(0, 40);
    const rejectionId = `rejected:${code}:${fingerprint}`;
    await prisma.paymentWebhook
      .upsert({
        where: { gatewayCode_eventId: { gatewayCode: PROVIDER_CODE, eventId: rejectionId } },
        create: {
          gatewayCode: PROVIDER_CODE,
          eventId: rejectionId,
          eventType: "rejected",
          payload: { reason: code } as never,
          processed: false,
          processingError: `Livraison refusée : ${code}`,
          attempts: 1,
        },
        update: {
          attempts: { increment: 1 },
          processingError: `Livraison refusée : ${code}`,
        },
      })
      .catch(() => null);

    return NextResponse.json(
      {
        success: false,
        error: {
          code,
          message: (error as Error)?.message || "Webhook SasPay refusé.",
        },
      },
      { status }
    );
  }

  try {
    const payment = await resolvePayment(event);
    const sessionVerified = payment ? sessionMatchesPayment(payment) : false;

    if (payment && !sessionVerified) {
      logger.warn("saspay.webhook.session_mismatch", {
        paymentId: payment.id,
        eventCurrency: event.currency || null,
        eventAmountMinor: event.amountMinor ?? null,
      });
    }

    const result = await handlePaymentWebhook(PROVIDER_CODE, rawBody, req.headers, {
      event,
      paymentId: payment?.id,
      // SasPay convertit la devise (USD → XOF) : le montant débité n'est plus
      // comparable à la commande. On a vérifié la session ci-dessus.
      skipAmountCheck: sessionVerified,
    });

    logger.info("saspay.webhook.accepted", {
      eventId: event.eventId,
      type: event.type,
      paymentId: payment?.id || null,
      sessionVerified,
      charged: event.amountMinor === undefined ? null : { amountMinor: event.amountMinor, currency: event.currency },
      duplicate: result.body.duplicate === true,
    });

    return NextResponse.json(
      {
        success: true,
        received: result.body.received,
        processed: result.body.processed,
        duplicate: result.body.duplicate,
        event: event.eventId,
      },
      { status: result.status }
    );
  } catch (error) {
    return paymentErrorResponse(error, req);
  }
}

