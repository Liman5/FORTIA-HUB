import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { resolveMoneyConfig } from "@/lib/data/currency";
import { parseSandboxState, runSandboxAction, initialSandboxState, sandboxPaymentClass, type SandboxInput } from "./sandboxModel";
import { conflictError } from "@/lib/server/errors";
import { validateProductHold, holdPrefix, money, saleState, courseCommissionState, type ProductHold } from "./ledger";
import type { SandboxFinanceResponse, SandboxPreview, SandboxAuditEntry } from "@/lib/data/sandboxFinance";

export const SANDBOX_KEY="academy:pro:sandbox:state:v1";
export const SANDBOX_AUDIT="academy:pro:sandbox:audit:v1:";
const holdsPrefix="academy:pro:hold:";
const stateKey=(owner?:string)=>owner?SANDBOX_KEY+":owner:"+owner:SANDBOX_KEY;
const auditPrefix=(owner?:string)=>SANDBOX_AUDIT+(owner?"owner:"+owner+":":"global:");
const professionalWhere={OR:[{stores:{some:{}}},{trainingCenters:{some:{}}},{teachingCourses:{some:{}}}]} satisfies Prisma.UserWhereInput;
async function assertProfessional(db:Prisma.TransactionClient,owner?:string){
  if(owner&&!await db.user.findFirst({where:{id:owner,...professionalWhere},select:{id:true}}))throw conflictError("Professionnel introuvable ou non autorisé pour la simulation.");
}
type AuditRecord=SandboxAuditEntry&{actor:string;before:ReturnType<typeof initialSandboxState>;after:ReturnType<typeof initialSandboxState>};

/** Writes ONLY namespaced virtual state and immutable audit record. Never writes to a real ledger. */
export async function updateSandboxFinance(actor:string,input:SandboxInput){
  return prisma.$transaction(async tx=>{
    await assertProfessional(tx,input.professionalId);
    const key=stateKey(input.professionalId);
    await tx.platformConfig.upsert({where:{key},create:{key,value:initialSandboxState()},update:{}});
    await tx.$queryRaw`SELECT key FROM platform_config WHERE key = ${key} FOR UPDATE`;
    const stateRow=await tx.platformConfig.findUniqueOrThrow({where:{key},select:{value:true}});
    const before=parseSandboxState(stateRow.value);
    const auditKey=auditPrefix(input.professionalId)+input.operationId;
    const existing=await tx.platformConfig.findUnique({where:{key:auditKey},select:{value:true}});
    if(existing){
      const record=existing.value as unknown as AuditRecord;
      if(record.actor!==actor||record.action!==input.action||record.amount!==input.amount||record.reason!==input.reason)throw conflictError("Cette référence d’opération est déjà utilisée.");
      return before; // no replayed credit, even after a later reset.
    }
    if(input.professionalId&&before.epoch===0&&input.action!=="reset")throw conflictError("Initialisez explicitement le compte de simulation avant toute opération fictive.");
    const at=new Date().toISOString();
    const after=runSandboxAction(before,input,at);
    const record:AuditRecord={id:input.operationId,action:input.action,amount:input.amount,reason:input.reason,actor,at,revision:after.revision,before,after};
    await tx.platformConfig.update({where:{key},data:{value:after}});
    await tx.platformConfig.create({data:{key:auditKey,value:record}});
    return after;
  });
}
export async function readProfessionalSimulation(ownerId:string){
  // The caller supplies the verified wallet owner, never an untrusted client parameter.
  const row=await prisma.platformConfig.findUnique({where:{key:stateKey(ownerId)},select:{value:true}});
  if(!row)return null;
  const state=parseSandboxState(row.value);
  return state.epoch>0?state:null;
}
export async function readSandboxFinance(owner?:string):Promise<SandboxFinanceResponse>{
  await assertProfessional(prisma,owner);
  const [state,audit,professionals,payments,otherPayments,freePayments,stores,config,refunds,payouts,holdRows,commissions]=await Promise.all([
    prisma.platformConfig.findUnique({where:{key:stateKey(owner)},select:{value:true}}),
    prisma.platformConfig.findMany({where:{key:{startsWith:auditPrefix(owner)}},orderBy:{updatedAt:"desc"},take:50,select:{value:true}}),
    prisma.user.findMany({where:professionalWhere,select:{id:true,name:true},orderBy:{name:"asc"},take:200}),
    prisma.paymentTransaction.findMany({where:{provider:"sandbox"},select:{provider:true,status:true,gatewayResponse:true}}),
    prisma.paymentTransaction.count({where:{provider:{notIn:["sandbox","free"]}}}),
    prisma.paymentTransaction.count({where:{provider:"free"}}),
    prisma.store.findMany({select:{id:true,name:true,isDemo:true,totalRevenueUsd:true}}),
    prisma.siteContent.findFirst({select:{fcfaRate:true}}),
    prisma.refund.findMany({orderBy:{createdAt:"desc"},take:100,select:{id:true,provider:true,status:true,currency:true,amountMinor:true,reason:true,createdAt:true,order:{select:{orderNumber:true}}}}),
    prisma.payoutRequest.findMany({orderBy:{requestedAt:"desc"},take:100,select:{id:true,storeName:true,status:true,amountUsd:true,amountFcfa:true,requestedAt:true}}),
    prisma.platformConfig.findMany({where:{key:{startsWith:holdsPrefix}},select:{key:true,value:true}}),
    prisma.instructorCommission.findMany({where:{OR:[{status:{startsWith:"pending:"}},{status:{in:["available","blocked","refunded"]}}]},orderBy:{createdAt:"desc"},take:100,select:{id:true,courseId:true,orderId:true,courseTitle:true,status:true,instructorEarningsUsd:true,order:{select:{orderNumber:true,status:true,refunds:{select:{status:true}}}}}})
  ]);
  const preview:SandboxPreview={paymentCounts:{sandboxConfirmed:0,sandboxOther:0,unclassified:otherPayments,free:freePayments},demoStores:0,demoRecordedMinorUsd:0,unclassifiedStores:0,unclassifiedRecordedMinorUsd:0};
  payments.forEach(p=>preview.paymentCounts[sandboxPaymentClass(p)]++);
  stores.forEach(s=>{if(s.isDemo){preview.demoStores++;preview.demoRecordedMinorUsd+=money(s.totalRevenueUsd)}else{preview.unclassifiedStores++;preview.unclassifiedRecordedMinorUsd+=money(s.totalRevenueUsd)}});
  const names=new Map(stores.map(s=>[s.id,s.name]));
  const holds=holdRows.map(row=>{
    const v=row.value as unknown as {storeId?:unknown}|null;
    if(typeof v?.storeId!=="string"||!names.has(v.storeId)||!row.key.startsWith(holdPrefix(v.storeId)))return null;
    return validateProductHold(row,v.storeId);
  }).filter((h):h is ProductHold=>h!==null);
  const orderRows=holds.length?await prisma.marketplaceOrder.findMany({where:{id:{in:[...new Set(holds.map(h=>h.orderId))]}},select:{id:true,status:true,currency:true,orderNumber:true,items:{select:{id:true,itemType:true,totalMinor:true,metadata:true}},refunds:{select:{status:true}}}}):[];
  const orders=new Map(orderRows.map(o=>[o.id,o]));
  const holdReview=holds.map(h=>{
    const order=orders.get(h.orderId),item=order?.items.find(i=>i.id===h.itemId);
    const meta=item?.metadata as {storeId?:string;professionalFeeMinor?:number}|null;
    const valid=order?.currency==="USD"&&item?.itemType==="product"&&item.totalMinor===h.gross&&meta?.storeId===h.storeId&&(meta.professionalFeeMinor===undefined||meta.professionalFeeMinor===h.fee);
    return {id:h.itemId,store:names.get(h.storeId)||"Boutique non rapprochée",orderNumber:order?.orderNumber||"Commande introuvable",state:valid?saleState(h,order):"reconciliation",netMinorUsd:h.gross-h.fee,until:h.until};
  });
  const courseCounts=new Map<string,number>();
  commissions.forEach(c=>{if(c.orderId&&c.courseId){const k=c.orderId+"/"+c.courseId;courseCounts.set(k,(courseCounts.get(k)||0)+1)}});
  return {
    scope:owner||null,professionals,
    state:parseSandboxState(state?.value),
    rate:resolveMoneyConfig(config).rate,
    events:audit.map(row=>{const e=row.value as unknown as AuditRecord;return {id:e.id,action:e.action,amount:e.amount,reason:e.reason,at:e.at,revision:e.revision}}),
    preview,
    review:{
      refunds:refunds.map(r=>({id:r.id,orderNumber:r.order.orderNumber,provider:r.provider,status:r.status,currency:r.currency,amountMinor:r.amountMinor,reason:r.reason,at:r.createdAt.toISOString()})),
      payouts:payouts.map(r=>({id:r.id,store:r.storeName,status:r.status,amountUsd:Number(r.amountUsd),amountFcfa:Number(r.amountFcfa),at:r.requestedAt.toISOString()})),
      holds:holdReview.sort((a,b)=>b.until-a.until).slice(0,100),
      invalidHolds:holdRows.length-holds.length+holdReview.filter(h=>h.state==="reconciliation").length,
      courseHolds:commissions.map(c=>({id:c.id,course:c.courseTitle,orderNumber:c.order?.orderNumber||"Commande introuvable",state:courseCommissionState(c,!!c.orderId&&!!c.courseId&&(courseCounts.get(c.orderId+"/"+c.courseId)||0)>1),netMinorUsd:money(c.instructorEarningsUsd),until:Number.isFinite(Date.parse(c.status.slice(8)))?Date.parse(c.status.slice(8)):null})),
    }
  };
}
