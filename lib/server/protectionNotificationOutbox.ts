import "server-only";
import {createHash,randomUUID} from "node:crypto";
import type {Prisma} from "@prisma/client";
import {prisma} from "@/lib/prisma";
import {deliverUserPush} from "@/lib/services/notifyUser";
import {escapeEmailHtml,isEmailConfigured,sendEmail} from "@/lib/server/email";
import {notificationDeepLink} from "@/lib/data/notificationTarget";
import {protectionSandboxRuntimeEnabled,protectionPilotUserAllowed} from "@/lib/modules/academy/protectionModel";
import {dueProtectionEvents,mayReceiveProtectionEvent,isScheduledKind,noticeCopy,protectedEventIdentity,type NoticeEnrollment,type ProtectionEvent,type ProtectionNoticeKind} from "@/lib/server/protectionNotificationRules";

type Tx=Prisma.TransactionClient;
type RawExecutor=Pick<Tx,"$executeRaw">;
const DAY=86_400_000,HOUR=3_600_000,SCAN_LIMIT=200;
// Local fixture workers remain independently testable. On deployed builds both
// actual participants (and a proposed replacement recipient) must be in the
// private pilot allowlist before even a durable inbox notice is created.
const privatePilotMode=()=>process.env.NODE_ENV==="production"||process.env.FORTIA_PROTECTION_PREPROD_ENABLED==="true";
const permitted=(e:NoticeEnrollment,userId?:string)=>!privatePilotMode()
 || protectionPilotUserAllowed(e.learner_id,e.teacher_id,...(userId?[userId]:[]));
const eventId=(e:ProtectionEvent)=>createHash("sha256").update(JSON.stringify([e.enrollmentId,e.userId,e.key])).digest("hex");
/** Server-only helper; call within the business transaction, using server-resolved recipients. */
export async function enqueueProtectionEvent(tx:RawExecutor,e:ProtectionEvent):Promise<void>{
 if(privatePilotMode()&&!protectionPilotUserAllowed(e.userId))throw new Error("Destinataire hors pilote Fortia Protection.");
 if(!protectedEventIdentity(e))throw new Error("Événement Fortia Protection invalide.");
 const at=e.scheduledAt??new Date(),expires=e.expiresAt??new Date(at.getTime()+(e.kind==="validation-open"?90:7)*DAY);
 if(!Number.isFinite(at.getTime())||!Number.isFinite(expires.getTime())||expires<at)throw new Error("Échéance Fortia Protection invalide.");
 await tx.$executeRaw`INSERT INTO fortia_protection_notification_outbox
 (id,event_key,user_id,enrollment_id,kind,scheduled_at,expires_at)
 VALUES(${eventId(e)},${e.key},${e.userId},${e.enrollmentId},${e.kind},${at},${expires})
 ON CONFLICT(enrollment_id,event_key,user_id) DO NOTHING`;
}
type EventRow={id:string;event_key:string;user_id:string;enrollment_id:string;kind:ProtectionNoticeKind;notification_id:string|null;expires_at:Date};
type ValidationRow={event_key:string;user_id:string;inbox_created_at:Date};
type ValidationSession={id:string;learnerConfirmedAt?:string|null;autoConfirmedAt?:string|null;evidenceVerifiedAt?:string|null;proposal?:unknown};
function validationSession(e:NoticeEnrollment,key:string){
 if(!Array.isArray(e.sessions))return undefined;
 return (e.sessions as ValidationSession[]).find(s=>s.evidenceVerifiedAt&&key==="validation-open:"+s.id+":"+s.evidenceVerifiedAt&&!s.learnerConfirmedAt&&!s.autoConfirmedAt&&!s.proposal);
}
async function dueValidationEvents(tx:Tx,e:NoticeEnrollment,now:Date):Promise<ProtectionEvent[]>{
 if(e.status!=="active")return [];
 const rows=await tx.$queryRaw<ValidationRow[]>`
 SELECT event_key,user_id,inbox_created_at FROM fortia_protection_notification_outbox
 WHERE enrollment_id=${e.id} AND user_id=${e.learner_id} AND kind='validation-open' AND inbox_created_at IS NOT NULL
 AND inbox_created_at <= ${new Date(now.getTime()-48*HOUR)} AND inbox_created_at > ${new Date(now.getTime()-72*HOUR)}`;
 return rows.flatMap(row=>{
   const s=validationSession(e,row.event_key);
   if(!s)return [];
   const grace=Math.max(Date.parse(s.evidenceVerifiedAt!),new Date(row.inbox_created_at).getTime());
   if(!Number.isFinite(grace)||now.getTime()<grace+48*HOUR||now.getTime()>=grace+72*HOUR)return [];
   return [{key:"validation-reminder:"+row.event_key,userId:e.learner_id,enrollmentId:e.id,kind:"validation-reminder" as const,scheduledAt:new Date(grace+48*HOUR),expiresAt:new Date(grace+72*HOUR)}];
 });
}
async function getEnrollment(tx:Tx,id:string){
 const rows=await tx.$queryRaw<NoticeEnrollment[]>`SELECT id,learner_id,teacher_id,status,sessions,installments,dispute FROM fortia_protection_enrollments WHERE id=${id}`;
 return rows[0]??null;
}
async function scanDueBatch(now:Date){
 return prisma.$transaction(async tx=>{
   if(privatePilotMode()&&!await protectionSandboxRuntimeEnabled(tx,true))return {inserted:0,scanned:0,more:false};
   // Cursor advances under lock; no permanent starvation of later IDs.
   const state=await tx.$queryRaw<{last_id:string}[]>`SELECT last_id FROM fortia_protection_notification_scan WHERE id=1 FOR UPDATE`;
   const rows=await tx.$queryRaw<NoticeEnrollment[]>`
   SELECT id,learner_id,teacher_id,status,sessions,installments,dispute FROM fortia_protection_enrollments
   WHERE id>${state[0]?.last_id??""} AND status IN ('active','awaiting_payment') ORDER BY id LIMIT ${SCAN_LIMIT}`;
   const events:ProtectionEvent[]=[];
   for(const e of rows){
     if(!permitted(e))continue;
     events.push(...dueProtectionEvents(e,now));
     if(Array.isArray(e.sessions)&&e.sessions.some(s=>s&&typeof s==="object"&&"evidenceVerifiedAt" in s&&s.evidenceVerifiedAt&&!s.learnerConfirmedAt&&!s.autoConfirmedAt))
       events.push(...await dueValidationEvents(tx,e,now));
   }
   const values=events.filter(protectedEventIdentity).map(e=>({id:eventId(e),event_key:e.key,user_id:e.userId,enrollment_id:e.enrollmentId,kind:e.kind,scheduled_at:(e.scheduledAt||now).toISOString(),expires_at:(e.expiresAt||new Date(now.getTime()+DAY)).toISOString()}));
   const inserted=values.length?await tx.$executeRaw`INSERT INTO fortia_protection_notification_outbox
   (id,event_key,user_id,enrollment_id,kind,scheduled_at,expires_at)
   SELECT x.id,x.event_key,x.user_id,x.enrollment_id,x.kind,x.scheduled_at,x.expires_at
   FROM jsonb_to_recordset(${JSON.stringify(values)}::jsonb)
   AS x(id text,event_key text,user_id text,enrollment_id text,kind text,scheduled_at timestamptz,expires_at timestamptz)
   ON CONFLICT(enrollment_id,event_key,user_id) DO NOTHING`:0;
   const more=rows.length===SCAN_LIMIT,next=more?rows[rows.length-1].id:"";
   await tx.$executeRaw`UPDATE fortia_protection_notification_scan SET last_id=${next} WHERE id=1`;
   return {inserted,scanned:rows.length,more};
 },{timeout:25_000});
}
async function eventStillRelevant(tx:Tx,row:EventRow,now:Date){
 if(new Date(row.expires_at).getTime()<=now.getTime())return false;
 const e=await getEnrollment(tx,row.enrollment_id);
 if(!e||!permitted(e,row.user_id)||!mayReceiveProtectionEvent(e,row.user_id,row.kind))return false;
 if(isScheduledKind(row.kind)){
   if(row.kind!=="session-unconfirmed"&&row.user_id!==e.learner_id)return false;
   const events=row.kind==="validation-reminder"?await dueValidationEvents(tx,e,now):dueProtectionEvents(e,now);
   return events.some(x=>x.key===row.event_key&&x.kind===row.kind&&x.userId===row.user_id);
 }
 if(row.kind==="validation-open")return e.status==="active"&&row.user_id===e.learner_id&&!!validationSession(e,row.event_key);
 if(["schedule-proposed","teacher-confirmed","reassignment-proposed"].includes(row.kind))return row.kind==="reassignment-proposed"?e.status==="reassignment_pending":e.status==="active";
 return true;
}
type Claimed={row:EventRow;notificationId:string;userId:string;email:string;sendExternal:boolean};
const getActiveAccount=(tx:Tx,userId:string)=>tx.user.findUnique({where:{id:userId},select:{email:true,isActive:true,accountStatus:true,isDemo:true}});
async function claimBatch(now:Date,external:boolean){
 return prisma.$transaction(async tx=>{
   if(privatePilotMode()&&!await protectionSandboxRuntimeEnabled(tx,true))return {results:[] as Claimed[],skipped:0,claimed:0};
   const rows=await tx.$queryRaw<EventRow[]>`SELECT id,event_key,user_id,enrollment_id,kind,notification_id,expires_at
   FROM fortia_protection_notification_outbox WHERE claimed_at IS NULL AND scheduled_at<=${now}
   ORDER BY scheduled_at,id LIMIT 20 FOR UPDATE SKIP LOCKED`;
   const results:Claimed[]=[];let skipped=0;
   for(const row of rows){
     const valid=protectedEventIdentity({key:row.event_key,userId:row.user_id,enrollmentId:row.enrollment_id,kind:row.kind});
     const account=valid?await getActiveAccount(tx,row.user_id):null;
     if(!account?.isActive||account.accountStatus!=="active"||!await eventStillRelevant(tx,row,now)){
       await tx.$executeRaw`UPDATE fortia_protection_notification_outbox SET claimed_at=${now},push_status='skipped',email_status='skipped' WHERE id=${row.id}`;
       skipped++;continue;
     }
     const copy=noticeCopy(row.kind),notificationId=randomUUID();
     // The durable inbox record and grace-period start must commit together.
     await tx.notification.create({data:{id:notificationId,userId:row.user_id,title:copy.title,message:copy.message,type:copy.type,linkTab:"protection:"+row.enrollment_id,isGlobal:false,isRead:false}});
     const sendExternal=external&&!account.isDemo;
     await tx.$executeRaw`UPDATE fortia_protection_notification_outbox SET claimed_at=${now},inbox_created_at=${now},notification_id=${notificationId},push_status=${sendExternal?"attempted":"skipped"},email_status=${sendExternal&&copy.email&&account.email?"attempted":"skipped"} WHERE id=${row.id}`;
     results.push({row,notificationId,userId:row.user_id,email:account.email||"",sendExternal});
   }
   return {results,skipped,claimed:rows.length};
 },{timeout:30_000});
}
type Delivery={push:typeof deliverUserPush;email:typeof sendEmail;emailConfigured:()=>boolean};
const liveDelivery:Delivery={push:deliverUserPush,email:sendEmail,emailConfigured:isEmailConfigured};
function mailContent(kind:ProtectionNoticeKind,enrollmentId:string){
 const copy=noticeCopy(kind),link=notificationDeepLink("protection:"+enrollmentId);
 if(!link)throw new Error("Lien Fortia Protection invalide.");
 const href=escapeEmailHtml("https://www.fortiahub.com"+link);
 return {subject:"Fortia Hub · "+copy.title,html:'<h2>'+escapeEmailHtml(copy.title)+'</h2><p>'+escapeEmailHtml(copy.message)+'</p><p><a href="'+href+'">Ouvrir mon espace de formation</a></p><p>Aucun code, document ou lien de visioconférence n’est demandé par cet e-mail.</p>'};
}
async function deliverClaim(c:Claimed,delivery:Delivery,now:Date){
 if(!c.sendExternal)return;
 const {row,userId,notificationId}=c;
 // Recheck access and account before external delivery. No evidence or URL in copy.
 const active=await prisma.$transaction(async tx=>{
   if(privatePilotMode()&&!await protectionSandboxRuntimeEnabled(tx))return null;
   const account=await getActiveAccount(tx,userId);
   const e=await getEnrollment(tx,row.enrollment_id);
   return account?.isActive&&account.accountStatus==="active"&&!account.isDemo&&e&&mayReceiveProtectionEvent(e,userId,row.kind)&&await eventStillRelevant(tx,row,now)?account:null;
 });
 const copy=noticeCopy(row.kind);let pushStatus="skipped",emailStatus="skipped";
 if(active){
   try{
     const r=await delivery.push(userId,{title:copy.title,message:copy.message,type:copy.type,linkTab:"protection:"+row.enrollment_id},notificationId);
     const sent=r.fcm.sent+r.webpush.sent,failed=r.fcm.failed+r.webpush.failed;
     pushStatus=sent>0?"accepted":failed>0?"failed":"skipped";
   }catch{pushStatus="failed";}
   if(copy.email&&c.email&&active.email===c.email&&delivery.emailConfigured()){
     try{emailStatus=await delivery.email({to:c.email,...mailContent(row.kind,row.enrollment_id),idempotencyKey:"fortia-protection-"+row.id})?"accepted":"failed";}
     catch{emailStatus="failed";}
   }
 }
 // Provider attempts aren't blindly repeated after a crash; DB inbox survives.
 await prisma.$executeRaw`UPDATE fortia_protection_notification_outbox SET push_status=${pushStatus},email_status=${emailStatus} WHERE id=${row.id} AND notification_id=${notificationId}`;
}
/** Internal worker. Tests supply an isolated DB, fake clock and mock transports. */
export async function dispatchProtectionNotifications(options:{now?:Date;external?:boolean;delivery?:Delivery}={}){
 const now=options.now??new Date(),external=options.external??false;
 let enqueued=0,scanned=0,scanPending=false,claimed=0,skipped=0,inboxCreated=0;
 for(let i=0;i<5;i++){
   const r=await scanDueBatch(now);enqueued+=r.inserted;scanned+=r.scanned;scanPending=r.more;
   if(!r.more)break;
 }
 for(let i=0;i<5;i++){
   const r=await claimBatch(now,external);claimed+=r.claimed;skipped+=r.skipped;inboxCreated+=r.results.length;
   for(let j=0;j<r.results.length;j+=5)await Promise.allSettled(r.results.slice(j,j+5).map(c=>deliverClaim(c,options.delivery??liveDelivery,options.now??new Date())));
   if(r.claimed<20)break;
 }
 return {enqueued,scanned,scanPending,claimed,skipped,inboxCreated};
}
export async function runProtectionNotifications(){
 if(process.env.FORTIA_PROTECTION_ENABLED!=="true"||(privatePilotMode()&&!await protectionSandboxRuntimeEnabled()))return {disabled:true as const};
 return dispatchProtectionNotifications({external:process.env.FORTIA_PROTECTION_NOTIFICATIONS_ENABLED==="true"});
}

