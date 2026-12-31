import "server-only";
import {createHash,randomUUID} from "node:crypto";
import type {Prisma} from "@prisma/client";
import {prisma} from "@/lib/prisma";
import {professionalVerification} from "@/lib/data/professionalKyc";
import {internalSandboxAllowed,internalSandboxRuntimeAllowed,internalSandboxRuntimeEnabled} from "@/lib/modules/payments/internalSandbox";
import {recordedPaymentMode} from "@/lib/modules/payments/providerMode";
import {AppError,forbiddenError,notFoundError,conflictError} from "@/lib/server/errors";
import {holdPrefix,money,saleState,validateProductHold,courseCommissionState} from "./ledger";
import type {SandboxCredit,SandboxPayout,SandboxWalletCurrency,SandboxWalletData,SandboxReviewCandidate} from "@/lib/data/sandboxWallet";
import {simulationDestinations,sandboxWalletCurrencies} from "@/lib/data/sandboxWallet";
type Db=Prisma.TransactionClient;
const orderInclude={items:{orderBy:{id:"asc" as const}},payments:true,refunds:{select:{status:true}},instructorCommissions:true} satisfies Prisma.MarketplaceOrderInclude;
type WithOrder=Prisma.MarketplaceOrderGetPayload<{include:typeof orderInclude}>;
type Pay=WithOrder["payments"][number];
type Attest={payment_id:string;order_id:string;proof_hash:string;reason:string;created_at:Date};
type PayoutRow={id:string;user_id:string;request_id:string;currency:SandboxWalletCurrency;amount_minor:bigint|number;destination:string;status:SandboxPayout["status"];requested_at:Date;reviewed_at:Date|null;review_reason:string|null};
type CreditWithOwner=SandboxCredit&{owner:string};
const LIMIT=100000000;
const finite=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=LIMIT;
const text=(v:unknown)=>typeof v==="string"?v:"";
const obj=(v:unknown)=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const liveEvidence=(v:unknown,depth=0):boolean=>{
 if(depth>4||!v||typeof v!=="object")return false;
 return Object.entries(v).some(([k,x])=>{
  const key=k.toLowerCase().replace(/[-_]/g,"");
  if(["mode","environment","fortiapaymentmode","paymentmode"].includes(key)&&typeof x==="string"&&/^(live|production|prod)$/i.test(x.trim()))return true;
  if(key==="livemode"&&(x===true||x==="true"))return true;
  if(["sandbox","testmode","istest"].includes(key)&&(x===false||x==="false"))return true;
  return liveEvidence(x,depth+1);
 });
};
export function verifiedSandboxCandidate(order:WithOrder):{payment:Pay;mode:"sandbox"|"unclassified"}|null{
 if(order.status!=="Paye"||order.currency!=="USD"||!order.buyerUserId||!internalSandboxAllowed(order.buyerUserId)||!order.paidAt||
    !finite(order.totalMinor)||order.totalMinor===0||order.items.length===0||order.refunds.some(r=>r.status!=="failed"))return null;
 const confirmed=order.payments.filter(p=>["Valide","Rembourse"].includes(p.status));
 if(confirmed.length!==1)return null;
 const p=confirmed[0],mode=recordedPaymentMode(p);
 if(p.status!=="Valide"||p.orderId!==order.id||p.userId!==order.buyerUserId||!p.confirmedAt||!p.providerRef||p.amountMinor!==order.totalMinor||
    p.currency!==order.currency||!["sandbox","saspay","stripe","paystack","flutterwave"].includes(p.provider)||mode==="live"||liveEvidence(p.gatewayResponse))return null;
 if(order.items.some(i=>!finite(i.totalMinor)||i.totalMinor!==i.unitPriceMinor*i.quantity)||order.items.reduce((sum,i)=>sum+i.totalMinor,0)!==order.totalMinor)return null;
 return {payment:p,mode};
}
function proofHash(order:WithOrder,payment:Pay){
 return createHash("sha256").update(JSON.stringify({
  id:payment.id,order:order.id,buyer:order.buyerUserId,provider:payment.provider,ref:payment.providerRef,currency:payment.currency,amount:payment.amountMinor,
  confirmedAt:payment.confirmedAt?.toISOString(),paidAt:order.paidAt?.toISOString(),fee:money(order.platformCommissionUsd),
  items:order.items.map(i=>[i.id,i.itemType,i.resourceId,i.totalMinor,i.unitPriceMinor,i.quantity,text(obj(i.metadata).storeId),text(obj(i.metadata).vendorId),text(obj(i.metadata).instructorId),text(obj(i.metadata).centerId),obj(i.metadata).professionalFeeMinor??null]),
 })).digest("hex");
}
async function eligibleOwner(db:Db,id:string){
 if(!internalSandboxAllowed(id))return false;
 const u=await db.user.findUnique({where:{id},select:{isActive:true,accountStatus:true,accountType:true,kycStatus:true,kycSubmissions:{select:{status:true,applicantType:true}}}});
 return !!u&&professionalVerification(u,u.kycSubmissions).status==="approuve";
}
async function assertOwner(db:Db,id:string){
 if(!await internalSandboxRuntimeAllowed(id,db)||!await eligibleOwner(db,id))throw forbiddenError("Portefeuille test réservé aux professionnels vérifiés du pilote.");
}
async function creditsForOrder(db:Db,order:WithOrder,source:SandboxCredit["source"]):Promise<CreditWithOwner[]|null>{
 const payment=verifiedSandboxCandidate(order);if(!payment)return null;
 const buyer=await db.user.findUnique({where:{id:order.buyerUserId!},select:{isActive:true,accountStatus:true}});
 if(!buyer?.isActive||buyer.accountStatus!=="active")return null;
 const totalFee=money(order.platformCommissionUsd);
 if(!finite(totalFee)||totalFee>order.totalMinor)return null;
 const fees=order.items.map(i=>{
  const snap=obj(i.metadata).professionalFeeMinor;
  return snap===undefined&&order.items.length===1?totalFee:typeof snap==="number"?snap:NaN;
 });
 if(fees.some((n,i)=>!finite(n)||n>order.items[i].totalMinor)||fees.reduce((a,b)=>a+b,0)!==totalFee)return null;
 const credits:CreditWithOwner[]=[];
 for(const [index,item] of order.items.entries()){
  if(!item.totalMinor)continue;
  const meta=obj(item.metadata),fee=fees[index],net=item.totalMinor-fee;
  if(!item.resourceId)return null;
  let owner="";
  if(item.itemType==="product"){
   const product=await db.product.findUnique({where:{id:item.resourceId},select:{vendorId:true,storeId:true,moderationStatus:true,fundsFrozen:true,store:{select:{vendorId:true,status:true}}}});
   if(!product||product.moderationStatus!=="ok"||product.fundsFrozen)return null;
   if(!product.storeId&&!product.vendorId){if(text(meta.storeId)||text(meta.vendorId))return null;continue;} // Platform-owned item, not a seller credit.
   if(!product.vendorId||!product.storeId||product.store?.status!=="active"||product.store.vendorId!==product.vendorId||
      text(meta.vendorId)!==product.vendorId||text(meta.storeId)!==product.storeId)return null;
   owner=product.vendorId;
   // Legacy hold rows, when present, are honored and never changed.
   const holdRow=await db.platformConfig.findUnique({where:{key:holdPrefix(product.storeId)+item.id},select:{key:true,value:true}});
   if(holdRow){
    const h=validateProductHold(holdRow,product.storeId);
    if(!h||h.orderId!==order.id||h.gross!==item.totalMinor||h.fee!==fee||saleState(h,order)!=="available")return null;
   }
  }else if(item.itemType==="course"){
   const course=await db.course.findUnique({where:{id:item.resourceId},select:{instructorId:true,centerId:true,moderationStatus:true,fundsFrozen:true,center:{select:{ownerId:true,status:true}}}});
   if(!course||course.moderationStatus!=="ok"||course.fundsFrozen)return null;
   if(!course.centerId&&!course.instructorId){if(text(meta.centerId)||text(meta.instructorId))return null;continue;}
   if(!course.instructorId||!course.centerId||course.center?.status!=="active"||course.center.ownerId!==course.instructorId||
      text(meta.instructorId)!==course.instructorId||text(meta.centerId)!==course.centerId)return null;
   owner=course.instructorId;
   const matches=order.instructorCommissions.filter(c=>c.courseId===item.resourceId);
   if(matches.length){
    const c=matches[0];
    if(matches.length!==1||c.instructorId!==owner||money(c.amountPaidUsd)!==item.totalMinor||money(c.platformFeeUsd)!==fee||money(c.instructorEarningsUsd)!==net)return null;
    const state=courseCommissionState({...c,order});
    if(state!=="available"&&!(state==="pending"&&c.status.startsWith("pending:")&&Date.parse(c.status.slice(8))<=Date.now()))return null;
   }
  }else return null;
  if(owner===order.buyerUserId||!await eligibleOwner(db,owner))return null;
  if(net>0)credits.push({id:item.id,owner,ref:order.orderNumber,title:item.title,currency:"USD",gross:item.totalMinor,fee,net,source,at:order.paidAt!.toISOString()});
 }
 return credits;
}
async function attestation(db:Db,paymentId:string){const a=await db.$queryRaw<Attest[]>`SELECT payment_id,order_id,proof_hash,reason,created_at FROM fortia_sandbox_payment_attestations WHERE payment_id=${paymentId} AND sandbox=true`;return a[0]||null;}
async function proofCredits(db:Db,order:WithOrder){
 const candidate=verifiedSandboxCandidate(order);if(!candidate)return [];
 if(candidate.mode==="sandbox")return await creditsForOrder(db,order,"provider-sandbox")||[];
 const a=await attestation(db,candidate.payment.id);
 if(!a||a.order_id!==order.id||a.proof_hash!==proofHash(order,candidate.payment))return [];
 return await creditsForOrder(db,order,"admin-attested")||[];
}
async function protectionCredits(db:Db,owner:string):Promise<SandboxCredit[]>{
 // An actual release ledger entry is required; reservations and refunded,
 // disputed or frozen enrollments do not count. Never infer from snapshot price.
 const rows=await db.$queryRaw<{id:string;enrollment_id:string;amount_fcfa:number;fee_fcfa:number;created_at:Date;title:string;learner_id:string}[]>`
 SELECT l.id,l.enrollment_id,l.amount_fcfa,l.fee_fcfa,l.created_at,c.title,e.learner_id
 FROM fortia_protection_ledger l JOIN fortia_protection_enrollments e ON e.id=l.enrollment_id
 JOIN courses c ON c.id::text=e.course_id
 WHERE l.kind='release' AND l.sandbox=true AND l.beneficiary=${owner}
 AND e.status IN ('active','completed') AND (e.dispute IS NULL OR e.dispute->>'resolvedAt' IS NOT NULL)
 AND c.moderation_status='ok' AND c.funds_frozen=false AND e.learner_id<>l.beneficiary
 AND e.learner_id IN (SELECT id::text FROM users WHERE is_active AND account_status='active')
 ORDER BY l.created_at DESC LIMIT 5001`;
 if(rows.length>5000)throw conflictError("Historique de test trop volumineux ; rapprochement requis.");
 return rows.filter(r=>internalSandboxAllowed(r.learner_id)&&finite(r.amount_fcfa)&&finite(r.fee_fcfa)&&r.fee_fcfa<r.amount_fcfa).map(r=>({id:r.id,ref:r.enrollment_id,title:r.title,currency:"XOF",gross:r.amount_fcfa,fee:r.fee_fcfa,net:r.amount_fcfa-r.fee_fcfa,at:r.created_at.toISOString(),source:"protection"}));
}
function payoutView(p:PayoutRow):SandboxPayout{
 return {id:p.id,currency:p.currency,amountMinor:Number(p.amount_minor),destination:p.destination,status:p.status,requestedAt:p.requested_at.toISOString(),reviewedAt:p.reviewed_at?.toISOString(),reviewReason:p.review_reason};
}
async function readData(db:Db,owner:string):Promise<SandboxWalletData>{
 await assertOwner(db,owner);
 const [products,courses]=await Promise.all([db.product.findMany({where:{vendorId:owner},select:{id:true}}),db.course.findMany({where:{instructorId:owner},select:{id:true}})]);
 const resources=[...products.map(x=>({itemType:"product",resourceId:x.id})),...courses.map(x=>({itemType:"course",resourceId:x.id}))];
 const orders=resources.length?await db.marketplaceOrder.findMany({where:{status:"Paye",currency:"USD",items:{some:{OR:resources}}},include:orderInclude,orderBy:{paidAt:"desc"},take:5001}):[];
 if(orders.length>5000)throw conflictError("Historique de test trop volumineux ; rapprochement requis.");
 const credits:SandboxCredit[]=[];
 for(const o of orders){for(const {owner:who,...credit} of await proofCredits(db,o))if(who===owner)credits.push(credit);}
 credits.push(...await protectionCredits(db,owner));
 const payouts=await db.$queryRaw<PayoutRow[]>`SELECT id,user_id,request_id,currency,amount_minor,destination,status,requested_at,reviewed_at,review_reason FROM fortia_sandbox_payouts WHERE sandbox=true AND user_id=${owner} ORDER BY requested_at DESC LIMIT 5001`;
 if(payouts.length>5000)throw conflictError("Historique des demandes de test à rapprocher.");
 const balances=sandboxWalletCurrencies.map(currency=>{
  const earned=credits.filter(c=>c.currency===currency).reduce((total,c)=>total+c.net,0);
  const sum=(status:SandboxPayout["status"])=>payouts.filter(p=>p.currency===currency&&p.status===status).reduce((total,p)=>total+Number(p.amount_minor),0);
  const pending=sum("pending"),paid=sum("simulated_paid");
  if(![earned,pending,paid].every(Number.isSafeInteger))throw conflictError("Montants de test à rapprocher.");
  return {currency,earned,pending,paid,available:Math.max(0,earned-pending-paid),overdrawn:earned<pending+paid};
 });
 return {enabled:true,balances,credits:credits.sort((a,b)=>b.at.localeCompare(a.at)).slice(0,100),payouts:payouts.slice(0,100).map(payoutView)};
}
export async function readSandboxWallet(owner:string){if(!await internalSandboxRuntimeAllowed(owner))return {enabled:false,balances:[],credits:[],payouts:[]} satisfies SandboxWalletData;return readData(prisma,owner);}
type RequestInput={requestId:string;currency:SandboxWalletCurrency;amountMinor:number;destination:string};
export async function requestSandboxPayout(owner:string,input:RequestInput){
 if(!sandboxWalletCurrencies.includes(input.currency)||!Number.isSafeInteger(input.amountMinor)||input.amountMinor<1||input.amountMinor>LIMIT||!simulationDestinations.includes(input.destination as typeof simulationDestinations[number]))throw new AppError(400,"INVALID_TEST_WITHDRAWAL","Montant ou destination de simulation invalide.");
 return prisma.$transaction(async tx=>{
  // A single row lock serializes requests and administrative decisions for
  // each UUID. Concurrent refund/freeze changes are rechecked on approval.
  if(!await internalSandboxRuntimeAllowed(owner,tx,true))throw forbiddenError("Pilote arrêté.");
  await tx.$queryRaw`SELECT id FROM users WHERE id::text=${owner} FOR UPDATE`;
  await assertOwner(tx,owner);
  const existing=await tx.$queryRaw<PayoutRow[]>`SELECT * FROM fortia_sandbox_payouts WHERE user_id=${owner} AND request_id=${input.requestId}`;
  if(existing[0]){
   const p=existing[0];if(p.currency!==input.currency||Number(p.amount_minor)!==input.amountMinor||p.destination!==input.destination)throw conflictError("Clé de demande déjà utilisée.");
   return payoutView(p);
  }
  const data=await readData(tx,owner),balance=data.balances.find(b=>b.currency===input.currency);
  if(!balance||balance.available<input.amountMinor||balance.overdrawn)throw conflictError("Solde de test disponible insuffisant.");
  const rows=await tx.$queryRaw<PayoutRow[]>`INSERT INTO fortia_sandbox_payouts(id,user_id,request_id,currency,amount_minor,destination) VALUES(${randomUUID()},${owner},${input.requestId},${input.currency},${input.amountMinor},${input.destination}) RETURNING *`;
  return payoutView(rows[0]);
 },{timeout:30000});
}
export async function reviewSandboxPayout(adminId:string,id:string,decision:"simulated_paid"|"rejected",reason:string){
 if(!await internalSandboxRuntimeEnabled())throw forbiddenError();
 return prisma.$transaction(async tx=>{
  if(!await internalSandboxRuntimeEnabled(tx,true))throw forbiddenError("Pilote arrêté.");
  const rows=await tx.$queryRaw<PayoutRow[]>`SELECT * FROM fortia_sandbox_payouts WHERE id=${id} AND sandbox=true`;const p=rows[0];
  if(!p)throw notFoundError("Demande de test introuvable.");
  await tx.$queryRaw`SELECT id FROM users WHERE id::text=${p.user_id} FOR UPDATE`;
  const latest=(await tx.$queryRaw<PayoutRow[]>`SELECT * FROM fortia_sandbox_payouts WHERE id=${id}`)[0];
  if(latest.status===decision)return payoutView(latest);
  if(latest.status!=="pending")throw conflictError("Demande de test déjà traitée.");
  if(decision==="simulated_paid"){
   const data=await readData(tx,p.user_id),balance=data.balances.find(b=>b.currency===p.currency);
   if(!balance||balance.overdrawn)throw conflictError("Le solde de test a changé. Refusez cette demande.");
  }
  const result=await tx.$queryRaw<PayoutRow[]>`UPDATE fortia_sandbox_payouts SET status=${decision},reviewed_at=now(),reviewed_by=${adminId},review_reason=${reason} WHERE id=${id} AND status='pending' RETURNING *`;
  if(!result[0])throw conflictError("Demande de test déjà traitée.");
  return payoutView(result[0]);
 },{timeout:30000});
}
function reviewView(order:WithOrder,payment:Pay,credits:CreditWithOwner[],a:Attest|null):SandboxReviewCandidate{
 return {paymentId:payment.id,orderNumber:order.orderNumber,provider:payment.provider,currency:"USD",amountMinor:payment.amountMinor,netMinor:credits.reduce((n,c)=>n+c.net,0),confirmedAt:payment.confirmedAt!.toISOString(),attested:!!a,attestedAt:a?.created_at.toISOString(),reason:a?.reason};
}
export async function listSandboxAdmin(){
 if(!await internalSandboxRuntimeEnabled())return {enabled:false,candidates:[],payouts:[]};
 const orders=await prisma.marketplaceOrder.findMany({where:{status:"Paye",currency:"USD",payments:{some:{status:"Valide",provider:{in:["saspay","stripe","paystack","flutterwave"]}}}},include:orderInclude,orderBy:{paidAt:"desc"},take:300});
 const candidates:SandboxReviewCandidate[]=[];
 for(const o of orders){
  const c=verifiedSandboxCandidate(o);if(c?.mode!=="unclassified")continue;
  const credits=await creditsForOrder(prisma,o,"admin-attested");if(!credits?.length)continue;
  const a=await attestation(prisma,c.payment.id);
  if(a&&(a.order_id!==o.id||a.proof_hash!==proofHash(o,c.payment)))continue;
  candidates.push(reviewView(o,c.payment,credits,a));if(candidates.length>=100)break;
 }
 const rows=await prisma.$queryRaw<(PayoutRow&{owner_name:string|null})[]>`SELECT p.*,u.name AS owner_name FROM fortia_sandbox_payouts p LEFT JOIN users u ON u.id::text=p.user_id WHERE p.sandbox=true ORDER BY CASE p.status WHEN 'pending' THEN 0 ELSE 1 END,p.requested_at DESC LIMIT 100`;
 return {enabled:true,candidates,payouts:rows.map(r=>({...payoutView(r),owner:r.owner_name||"Compte interne"}))};
}
export async function attestSandboxPayment(adminId:string,paymentId:string,reason:string){
 if(!await internalSandboxRuntimeEnabled())throw forbiddenError("Pilote désactivé.");
 if(reason.trim().length<10||reason.length>500)throw new AppError(400,"TEST_ATTESTATION","Précisez une preuve ou le motif de rapprochement du paiement de test.");
 return prisma.$transaction(async tx=>{
  if(!await internalSandboxRuntimeEnabled(tx,true))throw forbiddenError("Pilote arrêté.");
  const p=await tx.paymentTransaction.findUnique({where:{id:paymentId},select:{orderId:true}});
  if(!p?.orderId)throw notFoundError("Paiement non rapproché.");
  await tx.$queryRaw`SELECT id FROM marketplace_orders WHERE id::text=${p.orderId} FOR UPDATE`;
  const order=await tx.marketplaceOrder.findUnique({where:{id:p.orderId},include:orderInclude});
  const candidate=order&&verifiedSandboxCandidate(order);
  if(!order||!candidate||candidate.payment.id!==paymentId||candidate.mode!=="unclassified")throw conflictError("Ce paiement n'est pas éligible à une attestation de test.");
  const credits=await creditsForOrder(tx,order,"admin-attested");if(!credits?.length)throw conflictError("Provenance du bénéficiaire ou commission non rapprochée.");
  const hash=proofHash(order,candidate.payment),existing=await attestation(tx,paymentId);
  if(existing){if(existing.proof_hash!==hash||existing.order_id!==order.id)throw conflictError("Preuve de paiement modifiée.");return reviewView(order,candidate.payment,credits,existing);}
  const rows=await tx.$queryRaw<Attest[]>`INSERT INTO fortia_sandbox_payment_attestations(payment_id,order_id,proof_hash,admin_id,reason) VALUES(${paymentId},${order.id},${hash},${adminId},${reason.trim()}) RETURNING payment_id,order_id,proof_hash,reason,created_at`;
  return reviewView(order,candidate.payment,credits,rows[0]);
 },{timeout:30000});
}
