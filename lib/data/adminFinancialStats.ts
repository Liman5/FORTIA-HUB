// Montants enregistrés : jamais des estimations de catalogue ni des soldes retirable.
export type AdminOrder = { id?: string; status?: string; currency?: string; amountUsd?: unknown; platformCommissionUsd?: unknown; vendorEarningsUsd?: unknown; totalMinor?: number; paidAt?: string | Date | null; createdAt?: string | Date | null; items?: {id?:string; itemType?:string; totalMinor?:number; quantity?:number}[]; refunds?: {status?:string}[] };
export const isRecordedPaid=(status: unknown)=>String(status??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()==='paye';
const cents=(v:unknown):number|null=>{if(v===null||v===undefined||v==='')return null;const n=Number(v);return Number.isFinite(n)&&n>=0&&Number.isSafeInteger(Math.round(n*100))?Math.round(n*100):null;};
const groups: Record<string,string>={product:'Produits numériques',course:'Formations',service:'Services',storage:'Stockage',feature:'Options',subscription:'Abonnements'};
export function summarizeAdminFinancials(orders:readonly AdminOrder[], now=new Date()){
 const buckets=new Map<string,number>();let gross=0,fee=0,net=0,paid=0,review=0,undated=0;const acceptedIds=new Set<string>();const seen=new Set<string>();
 const week=Array.from({length:7},(_,i)=>{const d=new Date(now);d.setUTCHours(0,0,0,0);d.setUTCDate(d.getUTCDate()-6+i);return d.toISOString().slice(0,10)});
 const revenueMinor=week.map(()=>0),productSales=week.map(()=>0),orderCounts=week.map(()=>0);
 const add=(key:string,n:number)=>buckets.set(key,(buckets.get(key)||0)+n);
 for(const o of orders){if(!isRecordedPaid(o.status))continue;if(o.id&&seen.has(o.id)){review++;continue}if(o.id)seen.add(o.id);paid++;
  const amount=cents(o.amountUsd),commission=cents(o.platformCommissionUsd),earnings=cents(o.vendorEarningsUsd);
  if(String(o.currency||'').toUpperCase()!=='USD'||amount===null||commission===null||earnings===null||commission+earnings!==amount||(Number(o.totalMinor)>0&&o.totalMinor!==amount)||o.refunds?.some(r=>r.status!=='failed')){review++;continue;}
  gross+=amount;fee+=commission;net+=earnings;if(o.id)acceptedIds.add(o.id);
  const timestamp=o.paidAt;const date=timestamp?new Date(timestamp):null;if(!date||!Number.isFinite(date.valueOf()))undated++;const day=date&&Number.isFinite(date.valueOf())?week.indexOf(date.toISOString().slice(0,10)):-1;
  if(day>=0){revenueMinor[day]+=amount;orderCounts[day]++}
  const items=o.items??[];const coherent=items.length>0&&items.every(x=>Number.isSafeInteger(x.totalMinor)&&Number(x.totalMinor)>=0)&&items.reduce((s,x)=>s+Number(x.totalMinor),0)===amount;
  if(coherent){for(const i of items){add(groups[i.itemType||'']||'Autres opérations',Number(i.totalMinor)); if(day>=0&&i.itemType==='product'&&Number.isSafeInteger(i.quantity)&&Number(i.quantity)>0)productSales[day]+=Number(i.quantity)}}else add('Ventes historiques / non ventilées',amount);
 }
 return {grossUsd:gross/100,feeUsd:fee/100,netUsd:net/100,paid,review,undated,acceptedIds,revenue:revenueMinor.map(v=>v/100),productSales,orderCounts,weekLabels:week.map(s=>new Intl.DateTimeFormat('fr-FR',{weekday:'short',timeZone:'UTC'}).format(new Date(s+'T00:00:00Z'))),groups:[...buckets].map(([label,value])=>({label,value:value/100}))};
}
