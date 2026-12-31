import {notifyUserOnce} from "@/lib/services/notifyUser";
import {sendUserTransactionalNotice} from "@/lib/server/transactionalEmail";
// ============================================================
// FORTIA HUB — REMBOURSEMENTS (Phase 2)
// ------------------------------------------------------------
// • Remboursement via l'adaptateur du fournisseur de paiement.
// • Traçabilité complète (table refunds), jamais de suppression.
// • Remboursement TOTAL : paiement/commande → Rembourse et droits révoqués.
// • Remboursement PARTIEL : historique conservé, droits maintenus (règle métier).
// ============================================================

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { revokeEntitlementsByOrder, revokeEntitlementsByPayment } from "./entitlements";
import { getPaymentProvider } from "./providers";
import { configuredProviderMode,recordedPaymentMode,livePaymentsEnabled } from "./providerMode";
import { internalSandboxRuntimeAllowed, internalSandboxRuntimeEnabled } from "./internalSandbox";
import { PaymentError, type ProviderRefundResult } from "./types";

export interface RefundOrderInput {
  orderId: string;
  paymentId?: string;
  amountMinor?: number;
  reason: string;
  adminId: string;
}

/** Shared with the payout guard: lock affected stores (stable order) before the order. */
export async function lockRefundOrder(tx: Prisma.TransactionClient, orderId: string) {
  const order = await tx.marketplaceOrder.findUnique({where:{id:orderId},select:{storeId:true,items:{select:{metadata:true}}}});
  if (!order) throw new PaymentError(404,"ORDER_NOT_FOUND","Commande introuvable.");
  const stores = [...new Set([order.storeId, ...order.items.map(i => (i.metadata as {storeId?:string} | null)?.storeId)]
    .filter((id): id is string => !!id))].sort();
  for(const id of stores) await tx.$queryRaw`SELECT id FROM stores WHERE CAST(id AS text) = ${id} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM marketplace_orders WHERE CAST(id AS text) = ${orderId} FOR UPDATE`;
}
async function refundContext(db: Prisma.TransactionClient, input: RefundOrderInput) {
  const order = await db.marketplaceOrder.findUnique({where:{id:input.orderId},include:{payments:true,refunds:true}});
  if (!order) throw new PaymentError(404,"ORDER_NOT_FOUND","Commande introuvable.");
  if (order.status !== "Paye" && order.status !== "Rembourse") throw new PaymentError(409,"ORDER_NOT_PAID","Seule une commande payée peut être remboursée.");
  const payment = input.paymentId ? order.payments.find(row=>row.id===input.paymentId)
    : order.payments.find(row=>row.status==="Valide") || order.payments.find(row=>row.status==="Rembourse");
  if (!payment) throw new PaymentError(404,"PAYMENT_NOT_FOUND","Paiement introuvable pour cette commande.");
  if(recordedPaymentMode(payment)==="sandbox"&&(livePaymentsEnabled()||(process.env.NODE_ENV==="production"&&(payment.provider!=="sandbox"||!payment.userId||!await internalSandboxRuntimeAllowed(payment.userId,db)))))throw new PaymentError(403,"PILOT_ACCESS","Remboursement de test indisponible.");
  if (payment.status !== "Valide" && payment.status !== "Rembourse") throw new PaymentError(409,"PAYMENT_NOT_REFUNDABLE","Ce paiement n'est pas remboursable.");
  // A provider call still in progress or uncertain reserves its full amount.
  const alreadyReserved=order.refunds.filter(row=>row.status!=="failed"&&row.paymentId===payment.id).reduce((sum,row)=>sum+row.amountMinor,0);
  const remaining=payment.amountMinor-alreadyReserved;
  if (remaining<=0) throw new PaymentError(409,"ALREADY_REFUNDED","Montant intégralement remboursé ou déjà réservé.");
  const requested=input.amountMinor===undefined?remaining:Number(input.amountMinor);
  if (!Number.isSafeInteger(requested)||requested<=0) throw new PaymentError(400,"INVALID_AMOUNT","Montant de remboursement invalide.");
  if (requested>remaining) throw new PaymentError(409,"REFUND_TOO_LARGE","Le montant dépasse le solde remboursable restant.");
  return {order,payment,requested};
}
/** Reservation is persisted before any provider call; only complete through finalization. */
export async function reserveRefund(input: RefundOrderInput) {
  return prisma.$transaction(async tx=>{
    if(process.env.NODE_ENV==="production")await internalSandboxRuntimeEnabled(tx,true);
    await lockRefundOrder(tx,input.orderId);
    const {order,payment,requested}=await refundContext(tx,input);
    const refund=await tx.refund.create({data:{orderId:order.id,paymentId:payment.id,amountMinor:requested,currency:payment.currency,reason:String(input.reason||"").slice(0,500),status:"pending",provider:payment.provider,createdBy:input.adminId||null}});
    return {refund,payment};
  });
}
/** Provider adapters report accepted requests as succeeded; that is not final settlement. */
export function refundIsFinal(provider:string, result:ProviderRefundResult){
  if (!result.succeeded) return false;
  const status=String(result.raw?.status||"").trim().toLowerCase();
  switch(provider){
    case "sandbox": return result.raw?.mode==="sandbox";
    case "stripe": return status==="succeeded";
    case "paystack": return status==="processed";
    case "flutterwave": return status==="completed" || status==="successful";
    default: return false;
  }
}
/** Idempotent local accounting; provider success may be replayed by a webhook. */
export async function finalizeRefund(refundId:string, succeeded:boolean, providerRef?:string) {
  const known=await prisma.refund.findUnique({where:{id:refundId},select:{orderId:true}});
  if(!known) throw new PaymentError(404,"REFUND_NOT_FOUND","Remboursement introuvable.");
  const finalized=await prisma.$transaction(async tx=>{
    await lockRefundOrder(tx,known.orderId);
    const refund=await tx.refund.findUnique({where:{id:refundId},include:{payment:true}});
    if(!refund) throw new PaymentError(404,"REFUND_NOT_FOUND","Remboursement introuvable.");
    // A confirmed success is irreversible in the local ledger; a later failure
    // response or webhook must not release this reservation.
    const row=refund.status==="succeeded"?refund:await tx.refund.update({where:{id:refund.id},data:{status:succeeded?"succeeded":"failed",...(providerRef?{providerRef}:{}),processedAt:new Date()}});
    if(row.status==="succeeded"&&refund.paymentId&&refund.payment){
      const refunded=await tx.refund.aggregate({where:{paymentId:refund.paymentId,status:"succeeded"},_sum:{amountMinor:true}});
      if((refunded._sum.amountMinor||0)>=refund.payment.amountMinor){
        await tx.paymentTransaction.update({where:{id:refund.paymentId},data:{status:"Rembourse"}});
        // Multiple historical valid attempts must be reconciled before closing the order.
        // Keep access while another confirmed payment remains.
        const anotherPaid=await tx.paymentTransaction.count({where:{orderId:refund.orderId,status:"Valide"}});
        if (anotherPaid) return row;
        await tx.marketplaceOrder.update({where:{id:refund.orderId},data:{status:"Rembourse"}});
        await tx.instructorCommission.updateMany({where:{orderId:refund.orderId,OR:[{status:{startsWith:"pending:"}},{status:"available"},{status:"blocked"}]},data:{status:"refunded"}});
        await revokeEntitlementsByPayment(refund.paymentId,tx);
        await revokeEntitlementsByOrder(refund.orderId,tx);
      }
    }
    return row;
  });
  if(finalized.status==="succeeded"&&finalized.paymentId){
    try{
      const [payment,order]=await Promise.all([
        prisma.paymentTransaction.findUnique({where:{id:finalized.paymentId},select:{userId:true,orderId:true,provider:true,gatewayResponse:true}}),
        prisma.marketplaceOrder.findUnique({where:{id:finalized.orderId},select:{buyerUserId:true,orderNumber:true}})
      ]);
      if(payment?.userId&&payment.orderId===finalized.orderId&&order?.buyerUserId===payment.userId){
        const mode=recordedPaymentMode(payment);
        await Promise.all([sendUserTransactionalNotice(payment.userId,"refund-confirmed",refundId,{reference:order.orderNumber,mode}),notifyUserOnce(payment.userId,"refund:"+refundId,{title:mode==="sandbox"?"Remboursement de test":"Remboursement mis à jour",message:"Consultez les détails dans votre compte.",type:"info",linkTab:"member"})]);
      }
    }catch{/* Notification failure never alters the refund result. */}
  }
  return finalized;
}
export async function refundOrder(input: RefundOrderInput) {
  const initial=await refundContext(prisma,input);
  const mode=recordedPaymentMode(initial.payment);
  if(mode==="unclassified"||mode!==configuredProviderMode(initial.payment.provider)||(mode==="live"&&!livePaymentsEnabled()))throw new PaymentError(409,"REFUND_MODE_NOT_VERIFIED","Mode du paiement historique non rapproché ou mode réel désactivé. Aucun appel fournisseur effectué.");
  const provider=getPaymentProvider(initial.payment.provider);
  if(!provider?.refund) throw new PaymentError(501,"REFUND_UNSUPPORTED","Ce moyen de paiement ne permet pas le remboursement automatique.");
  if(!provider.isConfigured()) throw new PaymentError(503,"PROVIDER_NOT_CONFIGURED","Le fournisseur de paiement n'est pas configuré sur le serveur.");
  const {refund,payment}=await reserveRefund({...input,paymentId:initial.payment.id});
  const gatewayResponse=(payment.gatewayResponse||{}) as {paymentIntent?:string};
  try{
    if(mode==="sandbox"&&process.env.NODE_ENV==="production"&&(!payment.userId||!await internalSandboxRuntimeAllowed(payment.userId)))throw new PaymentError(403,"PILOT_ACCESS","Pilote arrêté avant remboursement.");
    const result=await provider.refund({providerRef:payment.providerRef||"",amountMinor:refund.amountMinor,currency:payment.currency,reason:input.reason,metadata:{paymentIntent:gatewayResponse.paymentIntent||"",orderId:refund.orderId,paymentId:payment.id}});
    if(refundIsFinal(payment.provider,result))return await finalizeRefund(refund.id,true,result.providerRef);
    // A request merely accepted or not confirmed remains pending. Preserve the
    // provider reference so its verified success webhook can finalize the ledger.
    if(result.providerRef) await prisma.refund.updateMany({where:{id:refund.id,status:"pending"},data:{providerRef:result.providerRef}});
    return await prisma.refund.findUniqueOrThrow({where:{id:refund.id}});
  }catch{
    // A thrown call or failed database write is not proof the provider refused.
    // Leave the monetary reservation pending rather than allow a duplicate refund.
    throw new PaymentError(502,"REFUND_UNCERTAIN","Résultat du remboursement à rapprocher auprès du fournisseur. La réservation reste en attente.");
  }
}

export async function listRefunds(limit = 100) {
  return prisma.refund.findMany({
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 200),
    include: {
      order: { select: { orderNumber: true, buyerEmail: true, status: true } },
      payment: { select: { provider: true, status: true } },
    },
  });
}
