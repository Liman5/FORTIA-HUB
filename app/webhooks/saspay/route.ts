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
import { strictCurrency } from "@/lib/modules/payments/money";
import { findPaymentByProviderRef } from "@/lib/modules/payments/payments";
import { getPaymentProvider } from "@/lib/modules/payments/providers";
import { fetchSaspayCheckoutStatus, fetchSaspayCheckoutSession, verifiedSaspaySession } from "@/lib/modules/payments/providers/saspay";
import { PaymentError } from "@/lib/modules/payments/types";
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
      strictCurrency(event.currency) === strictCurrency(candidate.currency) &&
      event.amountMinor !== candidate.amountMinor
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
    const payment=await resolvePayment(event);
    let sessionVerified=false;let canonical=event;
    if(event.type==="payment_succeeded" || event.type==="payment_failed"){
      if(!payment?.providerRef)throw new PaymentError(409,"PAYMENT_REFERENCE_MISMATCH","Session SasPay introuvable.");
      const raw=dataOf(event);
      const refs=new Set([event.providerRef,String(raw.reference||""),String(raw.id||"")].filter(Boolean));
      if(event.type==="payment_succeeded"){
        const session=await fetchSaspayCheckoutSession(payment.providerRef);
        if(!session||!verifiedSaspaySession(session,payment))throw new PaymentError(409,"PAYMENT_SESSION_UNVERIFIED","Montant, identité ou statut de la session SasPay non vérifié.");
        // Bind the signed webhook to the transaction of this exact verified session, not just metadata from the body.
        let associated=!!session.transactionReference&&refs.has(session.transactionReference);
        if(!associated){const status=await fetchSaspayCheckoutStatus(payment.providerRef);associated=!!status&&[status.transactionId,status.transactionReference].some(ref=>!!ref&&refs.has(ref))&&(status.status.toUpperCase()==="PAID"||status.transactionStatus.toUpperCase()==="SUCCESS");}
        if(!associated)throw new PaymentError(409,"PAYMENT_REFERENCE_MISMATCH","Transaction SasPay non associée à la session.");
        const eventCurrency=strictCurrency(event.currency);const eventAmount=event.amountMinor;
        if(!eventCurrency||!Number.isSafeInteger(eventAmount)||Number(eventAmount)<=0||(eventCurrency===strictCurrency(payment.currency)&&eventAmount!==payment.amountMinor))throw new PaymentError(409,"AMOUNT_MISMATCH","Montant reçu SasPay incohérent.");
        sessionVerified=true;
        canonical={...event,providerRef:payment.providerRef,paymentId:payment.id,amountMinor:payment.amountMinor,currency:payment.currency,metadata:{...event.metadata,verifiedProviderCharged:{amountMinor:eventAmount,currency:eventCurrency}}};
      }else{
        const status=await fetchSaspayCheckoutStatus(payment.providerRef);
        if(!status||![status.transactionId,status.transactionReference].some(ref=>!!ref&&refs.has(ref)))throw new PaymentError(409,"PAYMENT_REFERENCE_MISMATCH","Échec SasPay non associé à la session.");
        if(status.status.toUpperCase()==="PAID"||status.transactionStatus.toUpperCase()==="SUCCESS")canonical={...event,type:"ignored"};
        else canonical={...event,providerRef:payment.providerRef,paymentId:payment.id};
      }
    }
    const result=await handlePaymentWebhook(PROVIDER_CODE,rawBody,req.headers,{event:canonical,paymentId:payment?.id});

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

