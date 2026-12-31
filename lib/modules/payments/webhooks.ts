// ============================================================
// FORTIA HUB — WEBHOOKS DE PAIEMENT (Phase 2)
// ------------------------------------------------------------
// • Signature vérifiée par l'adaptateur du fournisseur.
// • Événement enregistré avec contrainte unique (fournisseur + eventId).
// • Traitement idempotent : un webhook rejoué ne crée jamais de doublon.
// • Vérification du montant et de la devise avant confirmation.
// ============================================================

import { prisma } from "@/lib/prisma";
import { finalizeRefund } from "./refunds";
import { strictCurrency } from "./money";
import { markOrderFailed, markOrderPaid } from "./orders";
import { findPaymentByProviderRef, sanitizeGatewayPayload } from "./payments";
import { getPaymentProvider } from "./providers";
import { internalSandboxRuntimeAllowed } from "./internalSandbox";
import {configuredProviderMode,recordedPaymentMode,livePaymentsEnabled} from "./providerMode";

import { PaymentError, type ParsedProviderEvent } from "./types";

export interface WebhookResult {
  status: number;
  body: {
    received: boolean;
    processed?: boolean;
    duplicate?: boolean;
    error?: string;
  };
}

export interface HandlePaymentWebhookOptions {
  /**
   * Événement DÉJÀ vérifié en amont (signature validée une seule fois).
   * Utilisé par les points d'entrée fournisseur qui doivent d'abord
   * rapprocher l'événement d'un paiement (ex. /webhooks/saspay).
   */
  event?: ParsedProviderEvent;
  /** Paiement identifié en amont par une réconciliation fournisseur. */
  paymentId?: string;

}

/**
 * Point d'entrée d'un webhook. Lève une PaymentError si la signature ou
 * la cohérence de la transaction est invalide (aucune modification alors).
 */
export async function handlePaymentWebhook(
  providerCode: string,
  rawBody: string,
  headers: Headers,
  options: HandlePaymentWebhookOptions = {}
): Promise<WebhookResult> {
  const provider = getPaymentProvider(providerCode);
  if (!provider) {
    throw new PaymentError(404, "PROVIDER_UNKNOWN", "Fournisseur de paiement inconnu.");
  }
  if (!provider.isConfigured()) {
    throw new PaymentError(
      503,
      "PROVIDER_NOT_CONFIGURED",
      "Ce fournisseur n'est pas configuré sur le serveur."
    );
  }

  if(configuredProviderMode(providerCode)==="sandbox"&&(livePaymentsEnabled()||(process.env.NODE_ENV==="production"&&providerCode!=="sandbox")))throw new PaymentError(403,"PILOT_ACCESS","Fournisseur sandbox désactivé.");
  const verified = options.event || (await provider.verifyWebhook(rawBody, headers));
  const event: ParsedProviderEvent = options.paymentId
    ? { ...verified, paymentId: options.paymentId }
    : verified;

  // ---- Idempotence : un même événement n'est traité qu'une fois ----
  const record = await prisma.paymentWebhook.upsert({
    where: {
      gatewayCode_eventId: { gatewayCode: provider.code, eventId: event.eventId },
    },
    create: {
      gatewayCode: provider.code,
      eventId: event.eventId,
      eventType: event.type,
      payload: sanitizeGatewayPayload(event.raw) as never,
      processed: false,
    },
    update: { attempts: { increment: 1 } },
    select: { id: true, processed: true },
  });

  if (record.processed) {
    return { status: 200, body: { received: true, processed: true, duplicate: true } };
  }

  try {
    await processEvent(provider.code,event);
    await prisma.paymentWebhook.update({
      where: { id: record.id },
      data: { processed: true, processedAt: new Date(), processingError: "" },
    });
    return { status: 200, body: { received: true, processed: true } };
  } catch (error) {
    const message =
      error instanceof PaymentError ? error.message : "Erreur de traitement du webhook.";
    await prisma.paymentWebhook
      .update({
        where: { id: record.id },
        data: { processingError: message.slice(0, 500) },
      })
      .catch(() => null);

    if (error instanceof PaymentError) throw error;
    throw new PaymentError(500, "WEBHOOK_PROCESSING_FAILED", message);
  }
}

export function assertPaymentEvent(providerCode:string,event:ParsedProviderEvent,payment:{id:string;provider:string;providerRef:string|null;amountMinor:number;currency:string}) {
  if(payment.provider!==providerCode || (event.paymentId && event.paymentId!==payment.id))throw new PaymentError(409,"PROVIDER_MISMATCH","Fournisseur ou paiement incohérent.");
  // Sandbox events are HMAC signed by the test harness; their internal ID is sufficient only for sandbox payments.
  if(!(providerCode==="sandbox"&&event.paymentId===payment.id&&!event.providerRef) && (!payment.providerRef || !event.providerRef || event.providerRef!==payment.providerRef))throw new PaymentError(409,"PAYMENT_REFERENCE_MISMATCH","Référence fournisseur incohérente.");
  if(event.type!=="payment_succeeded")return;
  const currency=strictCurrency(event.currency),expected=strictCurrency(payment.currency);
  if(!currency||!expected||currency!==expected||!Number.isSafeInteger(event.amountMinor)||Number(event.amountMinor)<=0||event.amountMinor!==payment.amountMinor)throw new PaymentError(409,"AMOUNT_MISMATCH","Montant ou devise du paiement non vérifiés.");
}

async function processEvent(providerCode:string,event:ParsedProviderEvent) {
  if (event.type === "ignored") return;

  if(event.type === "subscription_renewed") throw new PaymentError(409,"UNVERIFIED_RENEWAL","Renouvellement automatique sans preuve de paiement non autorisé.");

  if (event.type === "refund_succeeded") {
    await processRefundEvent(providerCode, event);
    return;
  }

  const payment = event.paymentId
    ? await prisma.paymentTransaction.findUnique({
        where: { id: event.paymentId },
        include: { order: true },
      })
    : await findPaymentByProviderRef(providerCode, event.providerRef);

  if (!payment) {
    throw new PaymentError(404, "PAYMENT_NOT_FOUND", "Paiement introuvable pour cet événement.");
  }
  if(providerCode==="sandbox"&&process.env.NODE_ENV==="production" &&
     (!await internalSandboxRuntimeAllowed(payment.userId)||(payment.gatewayResponse as {internalPilot?:unknown}|null)?.internalPilot!==true))
    throw new PaymentError(403,"PILOT_ACCESS","Tentative de test hors pilote.");
  if(recordedPaymentMode(payment)==="sandbox"&&(livePaymentsEnabled()||(process.env.NODE_ENV==="production"&&providerCode!=="sandbox")))throw new PaymentError(403,"PILOT_ACCESS","Paiement sandbox désactivé.");
  assertPaymentEvent(providerCode,event,payment);
  if (payment.status === "Rembourse") return;
  if (payment.status === "Valide") {
    // A prior success may have persisted the payment before its order transaction failed.
    if(event.type === "payment_succeeded" && payment.order && ["En_attente_API","Echoue"].includes(payment.order.status))
      await markOrderPaid(payment.order.id,{paymentId:payment.id,provider:providerCode,eventId:event.eventId});
    return;
  }
  // Un succès fournisseur VÉRIFIÉ reste prioritaire sur un échec antérieur :
  // SasPay peut émettre transaction.failed puis transaction.success après un
  // nouveau routage gateway. La commande passe alors de Echoue à Paye.
  const revivable = event.type === "payment_succeeded" && payment.status === "Echoue";
  if (payment.status !== "En_attente" && !revivable) {
    throw new PaymentError(409, "PAYMENT_STATE", "Paiement déjà terminé.");
  }
  if (!payment.order) {
    throw new PaymentError(404, "ORDER_NOT_FOUND", "Commande introuvable.");
  }

  if (event.type === "payment_failed") {
    const changed=await prisma.paymentTransaction.updateMany({
      where: { id: payment.id,status:"En_attente" },
      data: { status: "Echoue", failureReason: "Paiement refusé par le fournisseur." },
    });
    if(changed.count===1) await markOrderFailed(payment.order.id);
    return;
  }

  const existingResponse = (payment.gatewayResponse || {}) as Record<string, unknown>;
  const paymentIntent = String(
    (event.metadata as { paymentIntent?: string })?.paymentIntent || ""
  );

  const confirmPayment = (db:import("@prisma/client").Prisma.TransactionClient)=>db.paymentTransaction.updateMany({
    where: {
      id: payment.id,
      status: { in: ["En_attente", "Echoue"] },
    },
    data: {
      status: "Valide",
      confirmedAt: new Date(),
      eventId: event.eventId,
      providerRef: payment.providerRef || event.providerRef,
      gatewayResponse: {
        ...existingResponse,
        ...(paymentIntent ? { paymentIntent } : {}),
        // Montant réellement débité quand le fournisseur convertit la devise
        // (ex. SasPay : 25,00 USD demandés → 15 000 XOF débités).
        ...(event.metadata?.providerChargeConfirmed===false?{}:event.metadata?.verifiedProviderCharged&&providerCode==="saspay"?{providerCharged:event.metadata.verifiedProviderCharged}:event.currency&&event.amountMinor!==undefined?{providerCharged:{amountMinor:event.amountMinor,currency:event.currency}}:{}),
      } as never,
    },
  });

  const confirmed=providerCode==="sandbox"&&process.env.NODE_ENV==="production"?await prisma.$transaction(async tx=>{
    if(!await internalSandboxRuntimeAllowed(payment.userId,tx,true))throw new PaymentError(403,"PILOT_ACCESS","Pilote arrêté.");
    return confirmPayment(tx);
  }):await confirmPayment(prisma);

  if(confirmed.count===0){
    // A simultaneous failure cannot overwrite a verified success. A second success may
    // still have to complete the order if the first process stopped after its payment update.
    const fresh=await prisma.paymentTransaction.findUnique({where:{id:payment.id},select:{status:true}});
    if(fresh?.status!=="Valide")return;
  }

  await markOrderPaid(payment.order.id, {
    paymentId: payment.id,
    provider: providerCode,
    eventId: event.eventId,
  });
}

async function processRefundEvent(providerCode: string, event: ParsedProviderEvent) {
  const providerRef = String(event.providerRefundId || event.providerRef || "");
  if(!providerRef) return;
  const refunds=await prisma.refund.findMany({where:{provider:providerCode,providerRef},select:{id:true,amountMinor:true,currency:true,payment:{select:{userId:true,provider:true,gatewayResponse:true}}},take:2});
  if(refunds.length!==1)throw new PaymentError(409,"REFUND_REFERENCE_MISMATCH","Référence de remboursement non rapprochée.");
  const refund=refunds[0];
  if(recordedPaymentMode({provider:refund.payment?.provider||providerCode,gatewayResponse:refund.payment?.gatewayResponse})==="sandbox"&&(livePaymentsEnabled()||(process.env.NODE_ENV==="production"&&(providerCode!=="sandbox"||!refund.payment?.userId||!await internalSandboxRuntimeAllowed(refund.payment.userId)))))throw new PaymentError(403,"PILOT_ACCESS","Remboursement de test indisponible.");
  if(!strictCurrency(event.currency)||strictCurrency(event.currency)!==strictCurrency(refund.currency)||!Number.isSafeInteger(event.amountMinor)||event.amountMinor!==refund.amountMinor||Number(event.amountMinor)<=0)throw new PaymentError(409,"REFUND_AMOUNT_MISMATCH","Montant du remboursement non vérifié.");
  await finalizeRefund(refund.id,true,providerRef);
}
