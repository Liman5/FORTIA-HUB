import "server-only";
// Account-owned, purpose-limited transactional notifications; never supplied by browser input.
import {createHash} from "node:crypto";
import {prisma} from "@/lib/prisma";
import {notifyUserOnce} from "@/lib/services/notifyUser";
import {sendEmail,isEmailConfigured,escapeEmailHtml} from "@/lib/server/email";
export const TRANSACTIONAL_EMAIL_PREFIX="private:email-notice:";
type Kind="kyc-received"|"kyc-approved"|"order-confirmed"|"seller-sale-confirmed"|"refund-confirmed";
type NoticeItem={title:string;quantity:number};
export type NoticeMode="free"|"sandbox"|"live"|"unclassified";
export const noticeKey=(userId:string,kind:Kind,eventId:string)=>TRANSACTIONAL_EMAIL_PREFIX+userId+":"+kind+":"+eventId;
function origin(){
  // Set by the site owner, never by the request or a forwarded host value.
  for(const raw of [process.env.NEXT_PUBLIC_APP_URL,process.env.NEXT_PUBLIC_SITE_URL]){
   try{const u=new URL(String(raw||""));if(u.protocol==="https:"&&!u.username&&!u.password)return u.origin;}catch{}
  }
  return "https://www.fortiahub.com";
}
export function buildTransactionalNotice(kind:Kind,reference?:string,mode?:NoticeMode,items?:NoticeItem[]){
 const ref=reference?escapeEmailHtml(reference.slice(0,100)):"";
 const map={
  "kyc-received":{subject:"Dossier de vérification reçu",message:"Votre dossier a été reçu. Consultez votre compte pour suivre son traitement.",path:"/member"},
  "kyc-approved":{subject:"Vérification mise à jour",message:"Votre dossier a été approuvé. Consultez votre compte pour voir les informations et accès disponibles.",path:"/member"},
  "order-confirmed":{subject:mode==="sandbox"?"Commande de test confirmée":mode==="free"?"Accès gratuit confirmé":mode==="live"?"Paiement confirmé":"Commande enregistrée",message:mode==="sandbox"?"Votre commande de test est confirmée. Il ne s'agit pas d'un débit réel.":mode==="free"?"Votre accès gratuit est disponible dans votre bibliothèque.":mode==="live"?"Votre paiement a été confirmé. Consultez votre bibliothèque et les justificatifs disponibles.":"Votre commande est enregistrée. Consultez son statut et vos justificatifs dans votre compte.",path:"/library?onglet=receipts"},
  "seller-sale-confirmed":{subject:mode==="sandbox"?"Nouvelle commande de test":mode==="free"?"Nouvelle commande gratuite":"Nouvelle commande confirmée",message:mode==="sandbox"?"Une commande de test contenant vos produits a été confirmée. Aucun revenu réel n'est généré.":mode==="free"?"Un client a obtenu un accès gratuit à vos produits.":"Une commande contenant vos produits a été confirmée. Consultez votre espace professionnel pour son statut et ses revenus éventuels.",path:"/member"},
  "refund-confirmed":{subject:mode==="sandbox"?"Remboursement de test confirmé":mode==="live"?"Remboursement confirmé":"Remboursement mis à jour",message:mode==="sandbox"?"Le remboursement de test est enregistré. Aucun argent réel n'est transféré.":mode==="live"?"Votre remboursement a été confirmé par le fournisseur. Consultez votre compte pour suivre les détails.":"Le dossier de remboursement a été mis à jour. Consultez votre compte pour obtenir les détails.",path:"/library?onglet=receipts"}
 }[kind];
 const href=escapeEmailHtml(origin()+map.path);
 const itemList=items?.length?'<table role="presentation" style="width:100%;border-collapse:collapse;margin:16px 0"><tr><th align="left" style="padding:10px;background:#eef3f8">Article</th><th align="right" style="padding:10px;background:#eef3f8">Quantité</th></tr>'+items.map(item=>'<tr><td style="padding:12px 10px;border-bottom:1px solid #dce5ef">'+escapeEmailHtml(item.title.slice(0,300)||"Article")+'</td><td align="right" style="padding:12px 10px;border-bottom:1px solid #dce5ef">'+escapeEmailHtml(item.quantity)+'</td></tr>').join("")+'</table>':"";
 return {subject:"Fortia Hub · "+map.subject,html:`<!doctype html><html lang="fr"><body style="margin:0;background:#f2f5f9;color:#102743;font:16px Arial,sans-serif;padding:20px"><table role="presentation" style="width:100%;max-width:540px;margin:auto;background:#fff;border-radius:18px;overflow:hidden;border:1px solid #dce5ef"><tr><td style="background:#082344;color:#fff;padding:22px 20px;font-weight:bold;font-size:23px">FORTIA <span style="color:#efc467">HUB</span></td></tr><tr><td style="padding:24px"><h2 style="font-size:21px;margin:0 0 14px">${escapeEmailHtml(map.subject)}</h2><p style="line-height:1.6;margin:0 0 20px">${escapeEmailHtml(map.message)}</p>${itemList}${ref?`<p style="background:#eef3f8;padding:12px;border-radius:10px;font-size:14px">Référence : <strong>${ref}</strong></p>`:""}<p style="margin:24px 0"><a href="${href}" style="display:inline-block;border-radius:24px;background:#e8bc65;padding:12px 20px;color:#0b2647;text-decoration:none;font-weight:bold">Ouvrir Fortia Hub</a></p><p style="font-size:13px;color:#596d84">Pour votre sécurité, aucun mot de passe, code ou document n'est demandé par cet e-mail.</p></td></tr><tr><td style="padding:16px 24px;background:#f3f6fa;color:#607289;font-size:12px">Message transactionnel Fortia Hub</td></tr></table></body></html>`};
}
/**
 * Best-effort after commit. A unique private claim prevents duplicate notice calls;
 * Resend also receives a stable idempotency key. Never reverses a completed business action.
 */
export async function sendUserTransactionalNotice(userId:string,kind:Kind,eventId:string,details?:{reference?:string;mode?:NoticeMode;items?:NoticeItem[]}):Promise<boolean>{
 if(!isEmailConfigured()||!userId||!eventId||eventId.length>160)return false;
 const key=noticeKey(userId,kind,eventId);
 try{
  const account=await prisma.user.findUnique({where:{id:userId},select:{email:true,isDemo:true,isActive:true,accountStatus:true}});
  if(!account||!account.email||account.isDemo||!account.isActive||account.accountStatus!=="active")return false;
  const claim=await prisma.platformConfig.createMany({data:[{key,value:{state:"attempted",at:new Date().toISOString()},description:"Notification transactionnelle privée, protection contre les doublons"}],skipDuplicates:true});
  if(claim.count!==1)return false;
  const mail=buildTransactionalNotice(kind,details?.reference,details?.mode,details?.items);
  const sent=await sendEmail({to:account.email,...mail,idempotencyKey:"fortia-"+createHash("sha256").update(key).digest("hex")});
  await prisma.platformConfig.updateMany({where:{key},data:{value:{state:sent?"accepted":"failed",at:new Date().toISOString()}}});
  return sent;
 }catch{console.warn("[EMAIL] Notification transactionnelle indisponible.");return false;}
}

// Resolve recipients exclusively from the committed order and matching ownership.
// Never use an address submitted at checkout or disclose another seller's line items.
export async function sendOrderConfirmationNotices(orderId:string,mode:NoticeMode):Promise<void>{
 try{
  const order=await prisma.marketplaceOrder.findUnique({where:{id:orderId},include:{items:true}});
  if(!order||order.status!=="Paye"||!order.buyerUserId)return;
  const item=(line:{title:string;quantity:number}):NoticeItem=>({title:line.title,quantity:line.quantity});
  const details={reference:order.orderNumber,mode};
  const groups=new Map<string,NoticeItem[]>();
  const productIds=order.items.filter(i=>i.itemType==="product"&&i.resourceId).map(i=>i.resourceId!);
  const products=await prisma.product.findMany({where:{id:{in:productIds}},select:{id:true,vendorId:true,storeId:true,isDemo:true,store:{select:{vendorId:true,isDemo:true}}}});
  const byId=new Map(products.map(p=>[p.id,p]));
  for(const line of order.items){
   if(line.itemType!=="product"||!line.resourceId)continue;
   const product=byId.get(line.resourceId);
   const meta=line.metadata;
   if(!product||product.isDemo||!meta||typeof meta!=="object"||Array.isArray(meta))continue;
   const vendorId=product.vendorId;
   if(!vendorId||vendorId===order.buyerUserId||!product.storeId||product.store?.vendorId!==vendorId||product.store.isDemo||meta.storeId!==product.storeId||meta.vendorId!==vendorId)continue;
   groups.set(vendorId,[...(groups.get(vendorId)||[]),item(line)]);
  }
  await Promise.all([
   sendUserTransactionalNotice(order.buyerUserId,"order-confirmed",orderId,{...details,items:order.items.map(item)}),
   ...Array.from(groups,([id,items])=>Promise.all([
    sendUserTransactionalNotice(id,"seller-sale-confirmed",orderId,{...details,items}),
    notifyUserOnce(id,"sale:"+orderId,{title:mode==="sandbox"?"Commande de test":mode==="free"?"Commande gratuite":"Nouvelle commande",message:"Une commande de vos produits est disponible dans votre espace professionnel.",type:"success",linkTab:"vendor"})
   ]))
  ]);
 }catch{console.warn("[EMAIL] Notifications de commande indisponibles.");}
}
