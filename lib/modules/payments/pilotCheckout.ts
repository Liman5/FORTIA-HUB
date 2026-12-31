// Private server-side test checkout. Uses the normal order and webhook processing;
// no card, provider request, real ledger credit or payment secret is sent to the client.
import "server-only";
import {randomUUID} from "node:crypto";
import {prisma} from "@/lib/prisma";
import {internalSandboxRuntimeAllowed} from "./internalSandbox";
import {PaymentError,type ResolvedOrderItem} from "./types";
import {recordedPaymentMode} from "./providerMode";
import {getPaymentProvider} from "./providers";
import {handlePaymentWebhook} from "./webhooks";
import {assertPilotItems} from "./pilotAccess";
import {signSandboxPayload} from "./sandboxSigning";
function refuse(msg:string):never{throw new PaymentError(403,"PILOT_ACCESS",msg);}
/** Create exactly one synthetic provider transaction per server-side order, then
 * confirm via the regular verified HMAC webhook pipeline. Retry resumes it. */
export async function confirmPilotCheckout(orderId:string,buyerId:string){
 if(!await internalSandboxRuntimeAllowed(buyerId)||!getPaymentProvider("sandbox")?.isConfigured())refuse("Paiement de test indisponible.");
 const payment=await prisma.$transaction(async tx=>{
  if(!await internalSandboxRuntimeAllowed(buyerId,tx,true))refuse("Pilote de paiement arrêté.");
  await tx.$queryRaw`SELECT id FROM marketplace_orders WHERE id::text=${orderId} FOR UPDATE`;
  const order=await tx.marketplaceOrder.findUnique({where:{id:orderId},include:{items:true,payments:true}});
  if(!order||order.buyerUserId!==buyerId||order.paymentGateway!=="sandbox"||!["En_attente_API","Echoue","Paye"].includes(order.status)||order.totalMinor<=0||order.currency!=="USD")refuse("Commande de test invalide.");
  await assertPilotItems(tx,buyerId,order.items.map(i=>({type:i.itemType,resourceId:i.resourceId,metadata:i.metadata||{}} as Pick<ResolvedOrderItem,"type"|"resourceId"|"metadata">)));
  const providerRef="sbx_pilot_"+order.id;
  const existing=order.payments.find(p=>p.provider==="sandbox"&&p.providerRef===providerRef);
  if(order.payments.some(p=>p.id!==existing?.id))refuse("Une autre tentative existe pour cette commande.");
  if(existing){
   if(existing.userId!==buyerId||existing.amountMinor!==order.totalMinor||existing.currency!==order.currency||recordedPaymentMode(existing)!=="sandbox")refuse("Tentative de test incohérente.");
   return existing;
  }
  if(order.status==="Paye")refuse("Commande déjà soldée sans preuve de pilote.");
  const created=await tx.paymentTransaction.create({data:{
   orderId:order.id,userId:buyerId,provider:"sandbox",providerRef,transactionRef:"SBX-"+randomUUID(),
   amountUsd:order.totalMinor/100,amountMinor:order.totalMinor,currency:order.currency,status:"En_attente",
   gatewayResponse:{fortiaPaymentMode:"sandbox",mode:"sandbox",internalPilot:true},
  }});
  await tx.marketplaceOrder.update({where:{id:order.id},data:{transactionRef:created.transactionRef}});
  return created;
 });
 const raw=JSON.stringify({id:"internal-pilot:"+payment.id,type:"payment.succeeded",paymentId:payment.id,providerRef:payment.providerRef,amountMinor:payment.amountMinor,currency:payment.currency});
 const signature=signSandboxPayload(raw);
 if(!signature)refuse("Paiement de test indisponible.");
 const result=await handlePaymentWebhook("sandbox",raw,new Headers({"x-sandbox-signature":signature}));
 if(!result.body.processed)throw new PaymentError(409,"PILOT_PENDING","Confirmation de test à reprendre.");
 const fresh=await prisma.marketplaceOrder.findUnique({where:{id:orderId},select:{status:true}});
 if(fresh?.status!=="Paye")throw new PaymentError(409,"PILOT_PENDING","Confirmation de test à reprendre.");
 return payment.id;
}
