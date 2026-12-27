import { prisma } from '@/lib/prisma';
import { resolveMoneyConfig } from '@/lib/data/currency';
import { recordedPaymentMode } from '@/lib/modules/payments/providerMode';
import { validateProductHold, holdPrefix, money, saleState, courseCommissionState, type ProductHold } from './ledger';
import type { FinanceReviewResponse, FinanceProvenance } from '@/lib/data/financeReview';
const holdsPrefix='academy:pro:hold:';
export function classifyReviewPayment(row:{provider:string;status:string;gatewayResponse:unknown}): keyof FinanceProvenance['paymentCounts'] {
  if(row.provider==='free')return 'free';
  const mode=recordedPaymentMode(row);
  if(mode==='sandbox')return row.status==='Valide'?'sandboxConfirmed':'sandboxOther';
  if(mode==='live')return row.status==='Valide'?'liveConfirmed':'liveOther';
  return 'unclassified';
}
/** Identify only recorded confirmed provider payments, not current environment settings. */
export function recordedOrderPaymentMode(payments:readonly {provider:string;status:string;gatewayResponse:unknown}[]): 'sandbox'|'live'|'unclassified' {
 const confirmed=payments.filter(p=>['Valide','Rembourse'].includes(p.status)&&p.provider!=='free');
 const modes=new Set(confirmed.map(recordedPaymentMode));
 if(modes.size===1&&modes.has('sandbox'))return 'sandbox';
 if(modes.size===1&&modes.has('live'))return 'live';
 return 'unclassified';
}
/** Read-only review of recorded provider transactions; no balance creation, initialization or deletion. */
export async function readFinanceReview():Promise<FinanceReviewResponse>{
  const [payments,stores,config,refunds,payouts,holdRows,commissions]=await Promise.all([
    prisma.paymentTransaction.findMany({select:{provider:true,status:true,gatewayResponse:true}}),
    prisma.store.findMany({select:{id:true,name:true,isDemo:true,totalRevenueUsd:true}}),
    prisma.siteContent.findFirst({select:{fcfaRate:true}}),
    prisma.refund.findMany({orderBy:{createdAt:"desc"},take:100,select:{id:true,provider:true,status:true,currency:true,amountMinor:true,reason:true,createdAt:true,order:{select:{orderNumber:true}}}}),
    prisma.payoutRequest.findMany({orderBy:{requestedAt:"desc"},take:100,select:{id:true,storeName:true,status:true,amountUsd:true,amountFcfa:true,requestedAt:true}}),
    prisma.platformConfig.findMany({where:{key:{startsWith:holdsPrefix}},select:{key:true,value:true}}),
    prisma.instructorCommission.findMany({where:{OR:[{status:{startsWith:"pending:"}},{status:{in:["available","blocked","refunded"]}}]},orderBy:{createdAt:"desc"},take:100,select:{id:true,courseId:true,orderId:true,courseTitle:true,status:true,instructorEarningsUsd:true,order:{select:{orderNumber:true,status:true,refunds:{select:{status:true}}}}}})
  ]);
  const preview:FinanceProvenance={paymentCounts:{sandboxConfirmed:0,sandboxOther:0,liveConfirmed:0,liveOther:0,unclassified:0,free:0},demoStores:0,demoRecordedMinorUsd:0,unclassifiedStores:0,unclassifiedRecordedMinorUsd:0};
  payments.forEach(p=>preview.paymentCounts[classifyReviewPayment(p)]++);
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
    rate:resolveMoneyConfig(config).rate,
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
