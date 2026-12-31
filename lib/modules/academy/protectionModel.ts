/** Server-controlled Fortia Protection pilot: XOF integer arithmetic, no real money. */
import {internalSandboxEnabled,internalSandboxAllowed,internalSandboxRuntimeEnabled,internalSandboxAllUsers,internalSandboxUserIds} from "@/lib/modules/payments/internalSandbox";
import type {Prisma} from "@prisma/client";
export type ProtectionMode = "live" | "hybrid";
export type Platform = "zoom" | "google_meet" | "whatsapp" | "other";
export type ProtectionStatus = "awaiting_payment" | "active" | "completed" | "disputed" | "cancelled" | "reassignment_pending";
export type InstallmentStatus = "unpaid" | "reserved" | "released" | "refunded" | "settled";
export type ReleasePolicy = "milestones" | "completion";
export interface WeeklySession {
  id: string; title: string; objective: string; weekday: number; localTime: string; durationMinutes: number; timezone: "Africa/Lome"|"UTC";
  meetingUrl: string; installment: 1|2;
}
export interface PlanSession extends WeeklySession { startAt: string; endAt: string; }
export interface Session extends PlanSession {
  teacherConfirmedAt?: string; teacherConfirmedBy?: string; learnerConfirmedAt?: string;
  autoConfirmedAt?: string; evidence?: string; evidenceVerifiedAt?: string;
  evidenceVerifiedBy?: string;
  proposal?: { startAt: string; endAt: string; reason: string; reasonCode?:string; proposedAt: string; meetingUrl?: string };
}
export interface Installment {
  number: 1|2; amountFcfa: number; status: InstallmentStatus;
  releasedFcfa: number; refundedFcfa: number; feeFcfa: number;
}
export interface OfferDetails { title: string; description: string; priceFcfa: number; platform: Platform; releasePolicy: ReleasePolicy; sessions: WeeklySession[] }
export interface Offer extends OfferDetails { id: string; courseId: string; mode: ProtectionMode; version: number; active: boolean }
export interface Snapshot extends OfferDetails { mode: ProtectionMode; courseTitle: string; courseSlug: string; initialTeacherId: string; feeTotalFcfa: number; categoryId: string|null; acceptedAt: string; termsVersion: "sandbox-v1" }
export interface Resolution {
  decision: "resume" | "refund" | "reassign"; reason: string; refundFcfa?: number;
  newTeacherId?: string; newTeacherName?: string; proposedBy: string; proposedAt: string;
  adminIdentity: string; approvedBy?: string; approvedAt?: string;
  learnerAcceptedAt?: string; teacherAcceptedAt?: string;
}
export interface Dispute {
  reason: string; openedAt: string; openedBy: string; sessionId?: string;
  proposal?: Resolution; resolvedAt?: string; resolution?: "resume" | "refund" | "reassign";
}
export interface EnrollmentRow {
  id: string; course_id: string; learner_id: string; teacher_id: string;
  offer_id: string; offer_version: number; snapshot: Snapshot;
  sessions: Session[]; installments: Installment[]; status: ProtectionStatus; dispute: Dispute|null;
  created_at: Date; updated_at: Date; learner_name?: string; teacher_name?: string; conversation_id?: string|null;
}
export const PROTECTION_TERMS_VERSION = "sandbox-v1" as const;
export const HOURS_72 = 72 * 3600000;
export const MAX_PRICE = 100_000_000;
export const MAX_PROTECTION_OFFERS = 12;
export const protectionEnabled = () => process.env.FORTIA_PROTECTION_ENABLED === "true";
/** Production builds (including Vercel preview) fail closed unless explicitly
 * configured for a private pilot. Every authenticated participant is checked
 * separately; the general payment sandbox alone never authorizes this pilot. */
const deployedPilotConfigured=()=>process.env.NODE_ENV==="production"||process.env.FORTIA_PROTECTION_PREPROD_ENABLED==="true";
export const protectionSandboxEnabled = () => protectionEnabled()
  && process.env.FORTIA_PROTECTION_SANDBOX_ENABLED === "true"
  && process.env.PAYMENTS_SANDBOX_ENABLED === "true"
  && process.env.PAYMENTS_LIVE_ENABLED !== "true"
  && (!deployedPilotConfigured() || internalSandboxEnabled());
/** Only server-side allowlisted, authenticated participants in the pilot. */
export function protectionPilotUserAllowed(...ids:(string|null|undefined)[]):boolean {
  if(!protectionSandboxEnabled())return false;
  if(!deployedPilotConfigured())return true;
  return ids.length>0&&ids.every(internalSandboxAllowed);
}
/** Reads the admin-controlled switch; acquiring a shared lock in monetary
 * transactions serializes every mutation with an administrator disabling it. */
export async function protectionSandboxRuntimeEnabled(db?:Prisma.TransactionClient,lock=false):Promise<boolean>{
  if(!protectionSandboxEnabled())return false;
  return !deployedPilotConfigured()||await internalSandboxRuntimeEnabled(db,lock);
}
export function protectionSandboxParticipantFilter(){
  return {all:!deployedPilotConfigured()||internalSandboxAllUsers(),ids:internalSandboxUserIds()};
}
export function splitPrice(total: number): [number,number] {
  if (!Number.isSafeInteger(total) || total < 2 || total > MAX_PRICE) throw new Error("Invalid XOF total");
  return [Math.ceil(total/2),Math.floor(total/2)];
}
export function newInstallments(total: number): Installment[] {
  const [a,b]=splitPrice(total);
  return [1,2].map(n=>({number:n as 1|2,amountFcfa:n===1?a:b,status:"unpaid",releasedFcfa:0,refundedFcfa:0,feeFcfa:0}));
}
export const completedSession = (s: Session) => Boolean(s.teacherConfirmedAt && (s.learnerConfirmedAt || s.autoConfirmedAt));
export const confirmedProgress = (sessions: Session[]) => Math.floor(100*sessions.filter(completedSession).length/Math.max(1,sessions.length));
export function canAutoConfirm(s:Session,noticeAt:string|undefined,now:Date):boolean {
  if(!s.evidenceVerifiedAt || !s.evidence?.trim() || !s.teacherConfirmedAt || !noticeAt || s.proposal || completedSession(s)) return false;
  const evidenceAt=Date.parse(s.evidenceVerifiedAt), notifiedAt=Date.parse(noticeAt), submittedAt=Date.parse(s.teacherConfirmedAt);
  return Number.isFinite(evidenceAt)&&Number.isFinite(notifiedAt)&&Number.isFinite(submittedAt)
    && notifiedAt>=evidenceAt && evidenceAt>=submittedAt
    && now.getTime()>=Math.max(evidenceAt,notifiedAt)+HOURS_72;
}
export function allocation(total: number, count: number): number[] {
  if(!Number.isSafeInteger(total)||total<0||!Number.isSafeInteger(count)||count<1) throw new Error("Invalid allocation");
  const q=Math.floor(total/count), r=total%count;
  return Array.from({length:count},(_,i)=>q+(i<r?1:0));
}
export function sessionAmounts(tranche:Installment,sessions:Session[]):{session:Session;amount:number}[]{
  const relevant=sessions.filter(s=>s.installment===tranche.number);
  if(!relevant.length) throw new Error("Empty tranche");
  const parts=allocation(tranche.amountFcfa,relevant.length);
  return relevant.map((session,i)=>({session,amount:parts[i]}));
}
export function feeForAmount(totalFee:number,total:number,cumulative:number):number {
  if (![totalFee,total,cumulative].every(Number.isSafeInteger)||total<=0||totalFee<0||totalFee>total||cumulative<0||cumulative>total) throw new Error("Invalid fee");
  return Number(BigInt(totalFee)*BigInt(cumulative)/BigInt(total));
}
export function validatedMeetingUrl(raw:string,platform:Platform):string {
  const u=new URL(raw);
  if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash||u.hostname.endsWith(".")||!u.pathname||u.pathname==="/") throw new Error("Invalid meeting link");
  const host=u.hostname.toLowerCase();
  const suffix=(domain:string)=>host===domain||host.endsWith("."+domain);
  if(platform==="zoom"&&!suffix("zoom.us")&&!suffix("zoom.com")) throw new Error("Invalid Zoom link");
  if(platform==="google_meet"&&host!=="meet.google.com") throw new Error("Invalid Google Meet link");
  if(platform==="whatsapp"&&!["chat.whatsapp.com","call.whatsapp.com","wa.me"].includes(host)) throw new Error("Invalid WhatsApp link");
  if(platform==="other"&&(!host.includes(".")||/^\d|^\[|\.local$|\.internal$|\.localhost$/.test(host))) throw new Error("Invalid external meeting host");
  return u.toString();
}
export function checkSchedule(sessions:PlanSession[],now?:Date):boolean {
  if(sessions.length<2||sessions.length>100) return false;
  let previous=-Infinity;
  for(const s of sessions){
    const start=Date.parse(s.startAt),end=Date.parse(s.endAt);
    try { new Intl.DateTimeFormat("fr",{timeZone:s.timezone}); } catch {return false;}
    if(!Number.isFinite(start)||!Number.isFinite(end)||end-start<300000||end-start>12*3600000||start<previous||(now&&start<now.getTime())) return false;
    previous=end;
  }
  return true;
}

/** Initial rollout accepts two explicit non-DST zones. Generate real dates from
 * payment time, never lock a public course to an expiring cohort. */
export function createSchedule(templates: WeeklySession[],now:Date):PlanSession[] {
  if (templates.length<2||templates.length>100) throw new Error("Invalid schedule");
  let cursor=now.getTime()+30*60000;
  return templates.map((s) => {
    if(!["UTC","Africa/Lome"].includes(s.timezone)||!Number.isInteger(s.weekday)||s.weekday<1||s.weekday>7||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s.localTime)||!Number.isInteger(s.durationMinutes)||s.durationMinutes<5||s.durationMinutes>720) throw new Error("Invalid weekly slot");
    const [h,m]=s.localTime.split(":").map(Number);
    const start=new Date(cursor);start.setUTCHours(h,m,0,0);
    const weekday=start.getUTCDay()||7;
    start.setUTCDate(start.getUTCDate()+((s.weekday-weekday+7)%7));
    if(start.getTime()<cursor) start.setUTCDate(start.getUTCDate()+7);
    const end=new Date(start.getTime()+s.durationMinutes*60000);
    cursor=end.getTime();
    return {...s,startAt:start.toISOString(),endAt:end.toISOString()};
  });
}
export const trancheComplete=(sessions:Session[],number:1|2)=>sessions.filter(s=>s.installment===number).every(completedSession);
export function payableInstallment(row:EnrollmentRow):1|2|null {
  if(!["awaiting_payment","active"].includes(row.status))return null;
  if(row.installments[0].status==="unpaid")return 1;
  if(row.installments[1].status==="unpaid"&&trancheComplete(row.sessions,1))return 2;
  return null;
}

