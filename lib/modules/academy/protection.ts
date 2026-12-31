import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AppError, forbiddenError, notFoundError, conflictError } from "@/lib/server/errors";
import { enqueueProtectionEvent } from "@/lib/server/protectionNotificationOutbox";
import type { ProtectionNoticeKind } from "@/lib/server/protectionNotificationRules";
import { canWriteDomain } from "@/lib/shared/adminRoles";
import {computeCourseProgress} from "./progress";
import {getProtectedHybridEnrollmentId} from "./protectionAccess";
import {effectiveEntitlement,isSandboxEntitlement,sandboxEntitlementPaymentId,legacySandboxCourse} from "@/lib/modules/payments/entitlements";
import {readPolicy,writePolicy} from "./pedagogy";
import {resolveMoneyConfig} from "@/lib/data/currency";
import { z } from "zod";
import {
  type EnrollmentRow, type Offer, type OfferDetails, type Snapshot, type Session, type WeeklySession,
  type Dispute, type Resolution, type Installment, type ProtectionMode,
  PROTECTION_TERMS_VERSION, MAX_PRICE, MAX_PROTECTION_OFFERS, protectionEnabled, protectionSandboxEnabled, protectionPilotUserAllowed, protectionSandboxRuntimeEnabled, protectionSandboxParticipantFilter, newInstallments,
  createSchedule, checkSchedule, validatedMeetingUrl, confirmedProgress, completedSession,
  canAutoConfirm, sessionAmounts, feeForAmount, payableInstallment, trancheComplete
} from "./protectionModel";

type Tx=Prisma.TransactionClient;
type Db=typeof prisma;
type OfferRow={id:string;course_id:string;teacher_id:string;mode:ProtectionMode;version:number;active:boolean;details:OfferDetails};
type CourseRow={id:string;title:string;slug:string;category_id:string|null;instructor_id:string|null;center_owner:string|null;center_status:string|null;is_published:boolean;price:string;moderation_status:string;funds_frozen:boolean;teacher_active:boolean;teacher_kyc:string|null};
type UserRow={id:string;name:string;email:string;is_active:boolean;account_status:string;kyc_status:string};
const uuid=z.string().uuid();
const reasonCode=z.enum(["indisponibilite","connexion","urgence","demande_eleve","electricite","maladie","conflit_horaire","autre"]);
const weekly=z.object({id:uuid.optional(),title:z.string().trim().min(1).max(150),objective:z.string().trim().min(1).max(2000),weekday:z.number().int().min(1).max(7),localTime:z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),durationMinutes:z.number().int().min(5).max(720),timezone:z.enum(["Africa/Lome","UTC"]).default("Africa/Lome"),meetingUrl:z.string().trim().min(1).max(2048)});
export const offersInput=z.object({courseId:uuid,offers:z.array(z.object({id:uuid.optional(),version:z.number().int().positive().optional(),mode:z.enum(["live","hybrid"]),title:z.string().trim().min(1).max(150),description:z.string().trim().min(1).max(2000),priceFcfa:z.number().int().min(2).max(MAX_PRICE),platform:z.enum(["zoom","google_meet","whatsapp","other"]),releasePolicy:z.enum(["milestones","completion"]).default("milestones"),sessions:z.array(weekly).min(2).max(100),active:z.boolean()})).max(MAX_PROTECTION_OFFERS),publishCourse:z.boolean().optional()});
export const enrollmentInput=z.object({offerId:uuid,version:z.number().int().positive(),acceptTerms:z.literal(true)});
const iso=z.iso.datetime({offset:true});
export const enrollmentAction=z.discriminatedUnion("action",[
  z.object({action:z.literal("sandbox_pay"),installment:z.union([z.literal(1),z.literal(2)])}),
  z.object({action:z.literal("teacher_confirm"),sessionId:uuid,evidence:z.string().trim().min(10).max(4000)}),
  z.object({action:z.literal("learner_confirm"),sessionId:uuid}),
  z.object({action:z.literal("report_issue"),sessionId:uuid.optional(),reason:z.string().trim().min(10).max(4000)}),
  z.object({action:z.literal("propose_reschedule"),sessionId:uuid,startAt:iso,endAt:iso,reason:z.string().trim().min(5).max(2000),reasonCode:reasonCode.optional(),meetingUrl:z.string().max(2048).optional()}),
  z.object({action:z.literal("accept_reschedule"),sessionId:uuid,proposalId:iso}),
  z.object({action:z.literal("decline_reschedule"),sessionId:uuid,proposalId:iso}),
  z.object({action:z.literal("accept_reassignment"),proposalId:iso}),
  z.object({action:z.literal("decline_reassignment"),proposalId:iso}),
]);
export const adminAction=z.discriminatedUnion("action",[
  z.object({id:uuid,action:z.literal("verify_evidence"),sessionId:uuid,reason:z.string().trim().min(10).max(2000)}),
  z.object({id:uuid,action:z.literal("propose_resolution"),decision:z.enum(["resume","refund","reassign"]),reason:z.string().trim().min(10).max(4000),refundFcfa:z.number().int().min(0).max(MAX_PRICE).optional(),newTeacherId:uuid.optional()}),
  z.object({id:uuid,action:z.literal("approve_resolution"),proposalId:iso}),
  z.object({id:uuid,action:z.literal("reject_resolution"),proposalId:iso,reason:z.string().trim().min(5).max(2000)}),
]);
type Action=z.infer<typeof enrollmentAction>;
type AdminAction=z.infer<typeof adminAction>;
type Role="learner"|"teacher"|"admin"|"pendingTeacher";
type Admin={id:string;email:string;role:string};
function err(message:string):never {throw conflictError(message);}
const invalid=(message:string):never=>{throw new AppError(400,"PROTECTION_INVALID",message)};
export function requireProtection(){
  if(!protectionEnabled()) throw notFoundError("Fortia Protection n’est pas activé.");
}
function requireSandbox(){
  requireProtection();
  if(!protectionSandboxEnabled()) throw new AppError(503,"PROTECTION_SANDBOX_DISABLED","Paiement protégé indisponible. Aucun débit réel n’a été effectué.");
}
async function requireSandboxRuntime(db:Tx){
  if(!await protectionSandboxRuntimeEnabled(db,true))throw new AppError(503,"PROTECTION_SANDBOX_DISABLED","Le mode paiement simulé est arrêté. Aucun débit réel n’a été effectué.");
}
function assertPilot(...ids:(string|null|undefined)[]){
  if(!protectionPilotUserAllowed(...ids))throw forbiddenError("Le paiement simulé est réservé aux comptes de test autorisés. Aucun débit réel n’a été effectué.");
}
function enrollmentPilotAllowed(row:EnrollmentRow):boolean {
  return protectionPilotUserAllowed(row.learner_id,row.teacher_id);
}
export function safeParse<T>(schema:z.ZodType<T>,body:unknown):T {
  const parsed=schema.safeParse(body);
  if(!parsed.success) return invalid("Vérifiez les informations : "+parsed.error.issues[0]?.path.join("."));
  return parsed.data;
}
export const reply=(data:unknown)=>Response.json(data,{headers:{"Cache-Control":"private, no-store"}});
async function user(db:Tx,id:string,lock=false):Promise<UserRow|null>{
  const rows=lock?
    await db.$queryRaw<UserRow[]>`SELECT u.id::text,u.name,u.email,u.is_active,u.account_status,
    CASE WHEN u.kyc_status::text='approuve' AND EXISTS(SELECT 1 FROM kyc_submissions k WHERE k.applicant_id=u.id AND k.status::text='Approuve' AND (u.account_type::text<>'enterprise' OR k.applicant_type::text='enterprise')) THEN 'approuve' ELSE 'non_soumis' END AS kyc_status FROM users u WHERE u.id::text=${id} FOR SHARE`:
    await db.$queryRaw<UserRow[]>`SELECT u.id::text,u.name,u.email,u.is_active,u.account_status,
    CASE WHEN u.kyc_status::text='approuve' AND EXISTS(SELECT 1 FROM kyc_submissions k WHERE k.applicant_id=u.id AND k.status::text='Approuve' AND (u.account_type::text<>'enterprise' OR k.applicant_type::text='enterprise')) THEN 'approuve' ELSE 'non_soumis' END AS kyc_status FROM users u WHERE u.id::text=${id}`;
  return rows[0]??null;
}
async function assertActive(db:Tx,id:string):Promise<UserRow>{
  const u=await user(db,id,true);
  if(!u?.is_active||u.account_status!=="active")throw forbiddenError("Compte indisponible.");
  return u;
}
async function course(db:Tx,id:string,lock=false):Promise<CourseRow|null>{
  // Lock only course row; nullable joins cannot be locked in PostgreSQL.
  if(lock)await db.$queryRaw`SELECT id FROM courses WHERE id::text=${id} FOR UPDATE`;
  const rows=await db.$queryRaw<CourseRow[]>`
    SELECT c.id::text,c.title,c.slug,c.category_id::text,c.instructor_id::text,t.owner_id::text AS center_owner,t.status AS center_status,
           c.is_published,c.price::text AS price,c.moderation_status,c.funds_frozen,
           COALESCE(u.is_active AND u.account_status='active',false) AS teacher_active,CASE WHEN u.kyc_status::text='approuve' AND EXISTS(SELECT 1 FROM kyc_submissions k WHERE k.applicant_id=u.id AND k.status::text='Approuve' AND (u.account_type::text<>'enterprise' OR k.applicant_type::text='enterprise')) THEN 'approuve' ELSE 'non_soumis' END AS teacher_kyc
    FROM courses c LEFT JOIN training_centers t ON c.center_id=t.id
    LEFT JOIN users u ON c.instructor_id=u.id
    WHERE c.id::text=${id}`;
  return rows[0]??null;
}
const teacherCanPublish=(c:CourseRow)=>c.instructor_id===c.center_owner&&c.center_status==="active"&&c.teacher_active&&c.teacher_kyc==="approuve"&&c.moderation_status==="ok"&&!c.funds_frozen;
const courseAvailable=(c:CourseRow)=>c.is_published&&teacherCanPublish(c);
function offerView(row:OfferRow,owner:boolean):Offer{
  return {...row.details,id:row.id,courseId:row.course_id,mode:row.mode,version:row.version,active:row.active,
    sessions:row.details.sessions.map(s=>owner?s:{...s,meetingUrl:""})};
}
export async function getOffers(courseId:string,userId?:string,db:Db=prisma){
  if(!protectionEnabled()){
    // A direct-only course never becomes a regular video purchase by virtue of
    // the pilot flag being off. Expose only this public/owner presentation bit.
    const c=await course(db,courseId);
    const maySee=!!c&&(courseAvailable(c)||!!userId&&c.instructor_id===userId&&c.center_owner===userId);
    const baseAvailable=maySee?(await readPolicy(courseId,db)).baseAvailable!==false:undefined;
    return {offers:[],owner:false,editable:false,enabled:false,sandboxEnabled:false,baseAvailable};
  }
  const c=await course(db,courseId);
  if(!c) throw notFoundError("Formation introuvable.");
  const owner=!!userId&&c.instructor_id===userId&&c.center_owner===userId;
  const editable=owner&&teacherCanPublish(c);
  const baseAvailable=(await readPolicy(courseId,db)).baseAvailable!==false;
  if(!owner&&!courseAvailable(c))return {offers:[],owner:false,editable:false,enabled:true,sandboxEnabled:false};
  const rows=await db.$queryRaw<OfferRow[]>`SELECT * FROM fortia_protection_offers WHERE course_id=${courseId} AND teacher_id=${c.instructor_id||""} AND (${owner} OR active) AND (${baseAvailable} OR mode='live') ORDER BY mode,lower(details->>'title'),id`;
  return {offers:rows.map(r=>offerView(r,owner)),courseTitle:c.title,owner,editable,enabled:true,baseAvailable,sandboxEnabled:protectionPilotUserAllowed(userId,c.instructor_id)&&await protectionSandboxRuntimeEnabled(db)};
}

// Compare semantic terms instead of generated session UUIDs or arbitrary JSONB key order.
function offerTermsKey(mode:ProtectionMode, details:OfferDetails, active:boolean):string{
  return JSON.stringify([mode,active,details.title,details.description,details.priceFcfa,details.platform,details.releasePolicy,
    details.sessions.map(s=>[s.title,s.objective,s.weekday,s.localTime,s.durationMinutes,s.timezone,s.meetingUrl,s.installment])]);
}
export async function putOffers(userId:string,input:z.infer<typeof offersInput>,db:Db=prisma){
  requireProtection();
  // Defense in depth for internal callers as well as the route's Zod parser.
  if(input.offers.length>MAX_PROTECTION_OFFERS)invalid("Au maximum "+MAX_PROTECTION_OFFERS+" formules par formation.");
  const identifiers=input.offers.flatMap(o=>o.id?[o.id.toLowerCase()]:[]);
  if(new Set(identifiers).size!==identifiers.length)invalid("Une même formule ne peut être modifiée deux fois.");
  await db.$transaction(async tx=>{
    await assertActive(tx,userId);
    const c=await course(tx,input.courseId,true);
    if(!c||c.instructor_id!==userId||c.center_owner!==userId||!teacherCanPublish(c))throw forbiddenError("Centre actif, identité vérifiée et propriété de la formation requis.");
    const policy=await readPolicy(input.courseId,tx),baseAvailable=policy.baseAvailable!==false;
    if(baseAvailable&&input.publishCourse!==undefined)invalid("La publication du programme enregistré se règle depuis le Studio.");
    if(!baseAvailable&&input.offers.some(o=>o.mode!=="live"))invalid("Une formation uniquement en direct ne peut pas proposer de formule hybride sans programme enregistré.");
    // Serialize all versions and new slots of the same course with its locked row.
    const existing=await tx.$queryRaw<OfferRow[]>`SELECT * FROM fortia_protection_offers WHERE course_id=${input.courseId} FOR UPDATE`;
    for(const draft of input.offers){
      const draftId=draft.id?.toLowerCase(),old=draftId?existing.find(r=>r.id===draftId):undefined;
      if(old&&(old.teacher_id!==userId||old.mode!==draft.mode))throw forbiddenError("Cette formule ne vous appartient pas ou son type est différent.");
      if(!old&&draft.version!==undefined)err("Formule périmée. Rechargez.");
      if(!old&&draftId){
        // Reject external/colliding identifiers before insertion without exposing the other course.
        if((await tx.$queryRaw<{id:string}[]>`SELECT id FROM fortia_protection_offers WHERE id=${draftId} LIMIT 1`).length)err("Identifiant de formule indisponible. Rechargez.");
      }
      const sessions:WeeklySession[]=draft.sessions.map((s,i)=>{
        let url:string;
        try{url=validatedMeetingUrl(s.meetingUrl,draft.platform)}catch{return invalid("Lien de réunion invalide pour "+s.title);}
        return {...s,id:randomUUID(),meetingUrl:url,installment:i<Math.ceil(draft.sessions.length/2)?1:2};
      });
      createSchedule(sessions,new Date()); // validate server templates, no fixed dates stored.
      const details:OfferDetails={title:draft.title,description:draft.description,priceFcfa:draft.priceFcfa,platform:draft.platform,releasePolicy:draft.releasePolicy,sessions};
      const key=offerTermsKey(draft.mode,details,draft.active);
      if(old){
        // A response-lost replay (same or older version, same exact terms) is harmless:
        // never invalidate a buyer's selected version or replace session IDs unnecessarily.
        if(draft.version!==undefined&&draft.version>old.version)err("La formule a été modifiée. Rechargez avant de l’enregistrer.");
        if(offerTermsKey(old.mode,old.details,old.active)===key)continue;
        if(draft.version!==old.version)err("La formule a été modifiée. Rechargez avant de l’enregistrer.");
        if(existing.some(r=>r.id!==old.id&&r.teacher_id===userId&&offerTermsKey(r.mode,r.details,r.active)===key))err("Une formule identique existe déjà.");
        const version=old.version+1;
        await tx.$executeRaw`UPDATE fortia_protection_offers SET details=${JSON.stringify(details)}::jsonb, version=${version}, active=${draft.active}, updated_at=now() WHERE id=${old.id}`;
        Object.assign(old,{details,version,active:draft.active});
      }else{
        const duplicate=existing.find(r=>r.teacher_id===userId&&offerTermsKey(r.mode,r.details,r.active)===key);
        if(duplicate){
          if(draftId)err("Une formule identique existe déjà. Rechargez vos formules.");
          continue; // Supports old clients without an explicit stable new-offer UUID.
        }
        if(existing.length>=MAX_PROTECTION_OFFERS)err("Au maximum "+MAX_PROTECTION_OFFERS+" formules (historique compris) par formation.");
        const id=draftId||randomUUID();
        const inserted=await tx.$executeRaw`INSERT INTO fortia_protection_offers(id,course_id,teacher_id,mode,version,active,details) VALUES(${id},${input.courseId},${userId},${draft.mode},1,${draft.active},${JSON.stringify(details)}::jsonb) ON CONFLICT(id) DO NOTHING`;
        if(inserted!==1)err("Identifiant de formule indisponible. Rechargez.");
        existing.push({id,course_id:input.courseId,teacher_id:userId,mode:draft.mode,version:1,active:draft.active,details});
      }
    }
    // Never deactivate via omission. An explicit active=false versioned edit is required.
    if(!baseAvailable){
      // The Studio creates direct-only courses as unpublished bases with no
      // fabricated recorded lesson. The explicit choice to publish is committed
      // with at least one active live plan; removing the last plan unpublishes.
      if(existing.some(r=>r.active&&r.mode!=="live"))err("Une formule hybride active est incompatible avec ce type de formation.");
      const active=existing.filter(r=>r.teacher_id===userId&&r.mode==="live"&&r.active);
      if(input.publishCourse===true&&!active.length)err("Ajoutez au moins une formule en direct active avant de publier.");
      const isPublished=input.publishCourse??(c.is_published&&active.length>0);
      if(active.length){
        const priceXof=Math.min(...active.map(r=>r.details.priceFcfa));
        const rate=resolveMoneyConfig(await tx.siteContent.findFirst({select:{fcfaRate:true}})).rate;
        const price=Math.round(priceXof*100/rate)/100;
        if(!Number.isFinite(price)||price<=0||price>99999999.99)invalid("Le prix de présentation est incompatible avec le taux de change.");
        if(policy.priceXof!==priceXof||policy.rate!==rate)await writePolicy(tx,input.courseId,{...policy,priceXof,rate});
        if(Number(c.price)!==price||c.is_published!==isPublished)await tx.course.update({where:{id:input.courseId},data:{isPublished,price}});
      }else if(c.is_published!==isPublished){
        await tx.course.update({where:{id:input.courseId},data:{isPublished}});
      }
    }
  },{timeout:15000});
  return getOffers(input.courseId,userId,db);
}
async function lockEnrollment(db:Tx,id:string):Promise<EnrollmentRow>{
  const rows=await db.$queryRaw<EnrollmentRow[]>`SELECT * FROM fortia_protection_enrollments WHERE id=${id} FOR UPDATE`;
  if(!rows[0])throw notFoundError("Inscription introuvable.");
  return rows[0];
}
function roleOf(row:EnrollmentRow,userId:string):Role{
  if(row.learner_id===userId)return "learner";
  if(row.teacher_id===userId)return "teacher";
  if(row.status==="reassignment_pending"&&row.dispute?.proposal?.approvedAt&&row.dispute.proposal.newTeacherId===userId)return "pendingTeacher";
  throw notFoundError("Inscription introuvable.");
}
async function loadNames(tx:Tx,row:EnrollmentRow,role:Role){
  if(role==="pendingTeacher")return row;
  const [a,b]=await Promise.all([user(tx,row.learner_id),user(tx,row.teacher_id)]);
  return {...row,learner_name:a?.name||"Apprenant",teacher_name:b?.name||"Formateur"};
}
async function getChat(tx:Tx,row:EnrollmentRow):Promise<string|null>{
  if(row.installments[0].status==="unpaid")return null;
  const chats=await tx.$queryRaw<{id:string}[]>`SELECT id::text FROM conversations
    WHERE learner_id::text=${row.learner_id} AND instructor_id::text=${row.teacher_id} ORDER BY created_at LIMIT 1`;
  return chats[0]?.id||null;
}
async function ensureChat(tx:Tx,row:EnrollmentRow){
  // Reuse only actual current participant pair; do not invite replacement to old messages.
  const existing=await getChat(tx,row);
  const id=randomUUID();
  const c=await course(tx,row.course_id);
  if(existing){
    if(c?.instructor_id===row.teacher_id)await tx.$executeRaw`INSERT INTO conversation_contexts(id,conversation_id,kind,target_id,title)
      VALUES(${randomUUID()}::uuid,${existing}::uuid,'course',${row.course_id}::uuid,${row.snapshot.courseTitle.slice(0,200)}) ON CONFLICT(conversation_id,kind,target_id) DO NOTHING`;
    return;
  }
  if(c?.instructor_id===row.teacher_id){
    await tx.$executeRaw`INSERT INTO conversations(id,learner_id,instructor_id,course_id,created_at,updated_at)
      VALUES(${id}::uuid,${row.learner_id}::uuid,${row.teacher_id}::uuid,${row.course_id}::uuid,now(),now())
      ON CONFLICT(course_id,learner_id,instructor_id) DO NOTHING`;
    const chat=await getChat(tx,row);
    if(chat)await tx.$executeRaw`INSERT INTO conversation_contexts(id,conversation_id,kind,target_id,title)
      VALUES(${randomUUID()}::uuid,${chat}::uuid,'course',${row.course_id}::uuid,${row.snapshot.courseTitle.slice(0,200)}) ON CONFLICT(conversation_id,kind,target_id) DO NOTHING`;
  }else{
    // A replacement may teach another course in the same category; no false claim of ownership.
    const qualified=await tx.$queryRaw<{id:string;title:string}[]>`SELECT id::text,title FROM courses WHERE instructor_id::text=${row.teacher_id} AND category_id::text=${row.snapshot.categoryId||""} AND is_published AND moderation_status='ok' ORDER BY id LIMIT 1`;
    if(!qualified[0])throw forbiddenError("Le remplaçant n'est plus qualifié.");
    await tx.$executeRaw`INSERT INTO conversations(id,learner_id,instructor_id,course_id,created_at,updated_at)
      VALUES(${id}::uuid,${row.learner_id}::uuid,${row.teacher_id}::uuid,${qualified[0].id}::uuid,now(),now())
      ON CONFLICT(course_id,learner_id,instructor_id) DO NOTHING`;
  }
}
function hybridAccess(row:EnrollmentRow,runtime:boolean):boolean{
  return runtime&&enrollmentPilotAllowed(row)&&row.snapshot.mode==="hybrid"&&["active","completed"].includes(row.status)&&["reserved","released"].includes(row.installments[0].status);
}
function sanitizedDispute(dispute:Dispute|null){
  if(!dispute)return null;
  if(!dispute.proposal)return dispute;
  const {adminIdentity:_,...proposal}=dispute.proposal;void _;
  return {...dispute,proposal};
}
function enrollmentView(row:EnrollmentRow,role:Role,runtime:boolean,chat:string|null=null,scheduleHistory:unknown[]=[]){
  const pilotAllowed=runtime&&enrollmentPilotAllowed(row)&&(role!=="pendingTeacher"||protectionPilotUserAllowed(row.dispute?.proposal?.newTeacherId));
  const allowed=(s:Session)=>role==="teacher"||role==="admin"||role==="learner"&&pilotAllowed&&row.status==="active"&&["reserved","released"].includes(row.installments[s.installment-1].status)&&!s.proposal;
  const sessions=role==="pendingTeacher"?row.sessions.filter(s=>!completedSession(s)).map(s=>({id:s.id,title:s.title,objective:s.objective,weekday:s.weekday,localTime:s.localTime,durationMinutes:s.durationMinutes,timezone:s.timezone,installment:s.installment,startAt:s.startAt,endAt:s.endAt,meetingUrl:""})):
    row.sessions.map(s=>({...s,meetingUrl:allowed(s)?s.meetingUrl:"",...(s.proposal?{proposal:{...s.proposal,meetingUrl:role==="teacher"||role==="admin"?s.proposal.meetingUrl:undefined}}:{})}));
  const invite=role==="pendingTeacher";
  return {id:row.id,courseId:row.course_id,courseTitle:row.snapshot.courseTitle,courseSlug:row.snapshot.courseSlug,learnerId:invite?"":row.learner_id,teacherId:invite?"":row.teacher_id,
    learnerName:invite?"":row.learner_name,teacherName:invite?"":row.teacher_name,role,mode:row.snapshot.mode,title:row.snapshot.title,description:row.snapshot.description,platform:row.snapshot.platform,
    totalFcfa:row.snapshot.priceFcfa,feeTotalFcfa:row.snapshot.feeTotalFcfa,releasePolicy:row.snapshot.releasePolicy,
    progress:confirmedProgress(row.sessions),mutualProgress:Math.floor(100*row.sessions.filter(s=>s.teacherConfirmedAt&&s.learnerConfirmedAt).length/row.sessions.length),autoConfirmedCount:row.sessions.filter(s=>s.autoConfirmedAt&&!s.learnerConfirmedAt).length,
    status:row.status,scheduleConfirmed:row.installments[0].status!=="unpaid",installments:invite?[]:row.installments,sessions,
    dispute:invite?{reason:"Proposition de reprise d’une formation",openedAt:row.dispute?.openedAt,proposal:{decision:"reassign",proposedAt:row.dispute?.proposal?.proposedAt,approvedAt:row.dispute?.proposal?.approvedAt,teacherAcceptedAt:row.dispute?.proposal?.teacherAcceptedAt,learnerAcceptedAt:row.dispute?.proposal?.learnerAcceptedAt}}:sanitizedDispute(row.dispute),
    sandbox:true,sandboxEnabled:pilotAllowed,payableInstallment:role==="learner"&&pilotAllowed?payableInstallment(row):null,
    hybridAccess:role==="learner"&&hybridAccess(row,runtime),
    pedagogicalConversationId:invite?null:chat, scheduleHistory:invite?[]:scheduleHistory,
    createdAt:row.created_at,updatedAt:row.updated_at};
}
async function history(tx:Tx,row:EnrollmentRow){
  const rows=await tx.$queryRaw<{detail:Record<string,unknown>;created_at:Date}[]>`SELECT detail,created_at FROM fortia_protection_events WHERE enrollment_id=${row.id} AND action='accept_reschedule' ORDER BY created_at DESC LIMIT 100`;
  return rows.map(r=>({...r.detail,changedAt:r.created_at}));
}
function redactAudit(v:unknown):unknown{
  if(Array.isArray(v))return v.map(redactAudit);
  if(v&&typeof v==="object")return Object.fromEntries(Object.entries(v).filter(([key])=>!["meetingUrl","adminIdentity","email","phone"].includes(key)).map(([key,value])=>[key,redactAudit(value)]));
  return v;
}
async function adminExtras(tx:Tx,row:EnrollmentRow){
  const [audit,candidates]=await Promise.all([
    tx.$queryRaw<{action:string;actor:string;detail:unknown;created_at:Date}[]>`SELECT action,actor,detail,created_at FROM fortia_protection_events WHERE enrollment_id=${row.id} ORDER BY created_at DESC LIMIT 200`,
    row.snapshot.categoryId?tx.$queryRaw<{id:string;name:string;center_name:string}[]>`SELECT DISTINCT ON(u.id) u.id::text,u.name,t.center_name FROM users u JOIN courses c ON c.instructor_id=u.id
      JOIN training_centers t ON c.center_id=t.id AND t.owner_id=u.id WHERE u.id::text<>${row.learner_id} AND u.id::text<>${row.teacher_id} AND u.is_active AND u.account_status='active' AND u.kyc_status::text='approuve' AND EXISTS(SELECT 1 FROM kyc_submissions k WHERE k.applicant_id=u.id AND k.status::text='Approuve' AND (u.account_type::text<>'enterprise' OR k.applicant_type::text='enterprise')) AND
      t.status='active' AND c.category_id::text=${row.snapshot.categoryId} AND c.is_published AND c.moderation_status='ok' AND NOT c.funds_frozen ORDER BY u.id,t.center_name LIMIT 100`:Promise.resolve([])
  ]);
  return {refundableMinFcfa:reservedFunds(row)-earnedFunds(row),refundableMaxFcfa:reservedFunds(row),audit:audit.map(a=>({action:a.action,actor:a.actor,detail:redactAudit(a.detail),createdAt:a.created_at})),eligibleTeachers:candidates.filter(c=>protectionPilotUserAllowed(c.id)).map(c=>({id:c.id,name:c.name,centerName:c.center_name}))};
}
async function view(tx:Tx,row:EnrollmentRow,role:Role){
  const withNames=await loadNames(tx,row,role);
  const runtime=await protectionSandboxRuntimeEnabled(tx);
  const base=enrollmentView(withNames,role,runtime,role==="pendingTeacher"?null:await getChat(tx,row),role==="pendingTeacher"?[]:await history(tx,row));
  const notices=role==="pendingTeacher"?[]:await tx.$queryRaw<{event_key:string;inbox_created_at:Date}[]>`SELECT event_key,inbox_created_at FROM fortia_protection_notification_outbox WHERE enrollment_id=${row.id} AND user_id=${row.learner_id} AND kind='validation-open' AND inbox_created_at IS NOT NULL`;
  const sessions=base.sessions.map(s=>{
    const source=row.sessions.find(x=>x.id===s.id);
    if(!source?.evidenceVerifiedAt||completedSession(source)||row.status!=="active"||role==="pendingTeacher")return s;
    const notice=notices.find(x=>x.event_key==="validation-open:"+s.id+":"+source.evidenceVerifiedAt);
    if(!notice||new Date(notice.inbox_created_at).getTime()<Date.parse(source.evidenceVerifiedAt))return s;
    const autoConfirmAfter=new Date(Math.max(Date.parse(source.evidenceVerifiedAt),new Date(notice.inbox_created_at).getTime())+72*3600000).toISOString();
    return {...s,autoConfirmAfter};
  });
  let videoProgress:number|undefined;
  if(role!=="pendingTeacher"&&row.snapshot.mode==="hybrid"&&paid(row)){
    // An independently owned standard course still works as before; display its legitimate
    // progress instead of suggesting the learner has to repeat the same recorded lessons.
    const [c,grant,legacy]=await Promise.all([
      tx.course.findUnique({where:{id:row.course_id},select:{price:true,isPublished:true}}),
      tx.entitlement.findUnique({where:{userId_resourceType_resourceId:{userId:row.learner_id,resourceType:"course",resourceId:row.course_id}}}),
      tx.courseEnrollment.findUnique({where:{userId_courseId:{userId:row.learner_id,courseId:row.course_id}},select:{id:true}})
    ]);
    const separatelyOwned=!!c&&Number(c.price)===0&&c.isPublished||(grant?await effectiveEntitlement(grant,tx):!!legacy&&!await legacySandboxCourse(row.learner_id,row.course_id,tx));
    const pilot=separatelyOwned&&grant&&await isSandboxEntitlement(grant,tx)?await sandboxEntitlementPaymentId(grant,tx):null;
    videoProgress=(await computeCourseProgress(row.learner_id,row.course_id,tx,separatelyOwned?undefined:row.id,pilot||undefined)).progressPercent;
  }
  const hybridAccessNow=base.hybridAccess&&!!await getProtectedHybridEnrollmentId(row.learner_id,row.course_id,tx);
  return {...base,sessions,videoProgress,hybridAccess:hybridAccessNow,...(role==="admin"?await adminExtras(tx,row):{})};
}
async function event(tx:Tx,row:EnrollmentRow,actor:string,action:string,detail:unknown={}){
  await tx.$executeRaw`INSERT INTO fortia_protection_events(id,enrollment_id,actor,action,detail)
    VALUES(${randomUUID()},${row.id},${actor},${action},${JSON.stringify(detail)}::jsonb)`;
}
async function notice(tx:Tx,row:EnrollmentRow,userId:string,kind:ProtectionNoticeKind,key:string){
  await enqueueProtectionEvent(tx,{key,userId,enrollmentId:row.id,kind});
}
async function save(tx:Tx,row:EnrollmentRow){
  await tx.$executeRaw`UPDATE fortia_protection_enrollments SET teacher_id=${row.teacher_id},sessions=${JSON.stringify(row.sessions)}::jsonb,
    installments=${JSON.stringify(row.installments)}::jsonb,status=${row.status},dispute=${row.dispute?JSON.stringify(row.dispute):null}::jsonb,updated_at=now() WHERE id=${row.id}`;
}
async function commission(tx:Tx,total:number):Promise<number>{
  const rules=await tx.$queryRaw<{mode:string;value:string}[]>`SELECT mode,value::text FROM commission_rules WHERE is_active AND scope IN ('course','general') ORDER BY CASE WHEN scope='course' THEN 0 ELSE 1 END LIMIT 1`;
  const rule=rules[0]||{mode:"percent",value:"10"};
  if(rule.mode==="fixed"){
    // The existing fixed fee is USD; use only a server-configured conversion in sandbox, never display FX from client.
    const rows=await tx.$queryRaw<{rate:string}[]>`SELECT fcfa_rate::text AS rate FROM site_content LIMIT 1`;
    const rate=Number(rows[0]?.rate);
    if(!Number.isFinite(rate)||rate<=0)err("Taux de conversion des frais non défini pour ce test.");
    return Math.min(total,Math.max(0,Math.round(Number(rule.value)*rate)));
  }
  const bp=Math.round(Number(rule.value)*100);
  if(!Number.isSafeInteger(bp)||bp<0||bp>10000)err("Commission de formation invalide.");
  return Number(BigInt(total)*BigInt(bp)/10000n);
}
export async function createEnrollment(actor:string,input:z.infer<typeof enrollmentInput>,db:Db=prisma,now=new Date()){
  requireSandbox();
  assertPilot(actor);
  return db.$transaction(async tx=>{
    await requireSandboxRuntime(tx);
    await assertActive(tx,actor);
    // Course lock serializes purchase vs seller offer change and duplicate purchases for that course.
    const selected=(await tx.$queryRaw<OfferRow[]>`SELECT * FROM fortia_protection_offers WHERE id=${input.offerId}`)[0];
    if(!selected)throw notFoundError("Formule introuvable.");
    const c=await course(tx,selected.course_id,true);
    const o=(await tx.$queryRaw<OfferRow[]>`SELECT * FROM fortia_protection_offers WHERE id=${input.offerId} FOR SHARE`)[0];
    if(!c||!o||!courseAvailable(c)||!o.active||o.teacher_id!==c.instructor_id)throw notFoundError("Cette formule n'est plus proposée.");
    if((await readPolicy(c.id,tx)).baseAvailable===false&&o.mode!=="live")throw notFoundError("Cette formule n'est plus proposée.");
    assertPilot(actor,o.teacher_id);
    if(c.instructor_id===actor)throw forbiddenError("Vous ne pouvez pas acheter votre propre formation.");
    if(o.version!==input.version)err("La formule a changé. Consultez les nouveaux détails avant de confirmer.");
    const previous=(await tx.$queryRaw<EnrollmentRow[]>`SELECT * FROM fortia_protection_enrollments WHERE learner_id=${actor} AND course_id=${c.id} AND status<>'cancelled' FOR UPDATE`)[0];
    if(previous){
      if(previous.offer_id!==o.id||previous.offer_version!==o.version)err("Une autre inscription protégée existe déjà pour cette formation.");
      return view(tx,previous,"learner");
    }
    const id=randomUUID();
    const snapshot:Snapshot={...o.details,mode:o.mode,courseTitle:c.title,courseSlug:c.slug,initialTeacherId:o.teacher_id,categoryId:c.category_id,
      feeTotalFcfa:await commission(tx,o.details.priceFcfa),termsVersion:PROTECTION_TERMS_VERSION,acceptedAt:now.toISOString()};
    const row:EnrollmentRow={id,course_id:c.id,learner_id:actor,teacher_id:o.teacher_id,offer_id:o.id,offer_version:o.version,snapshot,
      sessions:createSchedule(snapshot.sessions,now),installments:newInstallments(snapshot.priceFcfa),status:"awaiting_payment",dispute:null,created_at:now,updated_at:now};
    await tx.$executeRaw`INSERT INTO fortia_protection_enrollments(id,course_id,learner_id,teacher_id,offer_id,offer_version,snapshot,sessions,installments,status)
      VALUES(${id},${c.id},${actor},${o.teacher_id},${o.id},${o.version},${JSON.stringify(snapshot)}::jsonb,${JSON.stringify(row.sessions)}::jsonb,${JSON.stringify(row.installments)}::jsonb,${row.status})`;
    await event(tx,row,actor,"enrolled",{version:o.version,termsVersion:snapshot.termsVersion});
    // Not a paid enrollment yet: never notify trainer that payment was made.
    return view(tx,row,"learner");
  },{timeout:15000});
}
export async function getEnrollment(actor:string,id:string,db:Db=prisma){
  requireProtection();
  await assertActive(db,actor);
  const row=(await db.$queryRaw<EnrollmentRow[]>`SELECT * FROM fortia_protection_enrollments WHERE id=${id}`)[0];
  if(!row)throw notFoundError("Inscription introuvable.");
  return view(db,row,roleOf(row,actor));
}
export async function learnerEnrollmentCount(actor:string,db:Db=prisma){
  if(!protectionEnabled())return 0;
  await assertActive(db,actor);
  const rows=await db.$queryRaw<{n:number}[]>`SELECT count(*)::int n FROM fortia_protection_enrollments WHERE learner_id=${actor}`;
  return rows[0]?.n||0;
}
export async function listEnrollments(actor:string,db:Db=prisma){
  if(!protectionEnabled())return [];
  await assertActive(db,actor);
  const rows=await db.$queryRaw<EnrollmentRow[]>`SELECT * FROM fortia_protection_enrollments WHERE learner_id=${actor} OR teacher_id=${actor}
    OR (status='reassignment_pending' AND dispute #>> '{proposal,newTeacherId}'=${actor} AND dispute #>> '{proposal,approvedAt}' IS NOT NULL)
    ORDER BY updated_at DESC LIMIT 100`;
  const result=[];
  for(let i=0;i<rows.length;i+=5)result.push(...await Promise.all(rows.slice(i,i+5).map(r=>view(db,r,roleOf(r,actor)))));
  return result;
}
function requireRole(actual:Role,wanted:Role){if(actual!==wanted)throw forbiddenError();}
function onlySession(row:EnrollmentRow,id:string):Session{
  const s=row.sessions.find(x=>x.id===id);
  if(!s)throw notFoundError("Séance introuvable.");
  return s;
}
function eligibleSession(row:EnrollmentRow,s:Session,now:Date){
  if(row.status!=="active"||s.proposal||!["reserved","released"].includes(row.installments[s.installment-1].status))err("Séance non disponible ou tranche non réglée.");
  if(now.getTime()<Date.parse(s.endAt))err("La séance n’est pas encore terminée.");
  if(row.sessions.slice(0,row.sessions.indexOf(s)).some(x=>!completedSession(x)))err("Validez d’abord les étapes précédentes.");
}
async function ledger(tx:Tx,row:EnrollmentRow,i:Installment,kind:"reserve"|"release"|"refund",amount:number,beneficiary?:string,fee=0,suffix=""){
  if(!amount)return;
  if(!Number.isSafeInteger(amount)||amount<0||fee<0||fee>amount)err("Écriture de test invalide.");
  const id=[row.id,i.number,kind,suffix].join(":");
  await tx.$executeRaw`INSERT INTO fortia_protection_ledger(id,enrollment_id,installment,kind,amount_fcfa,fee_fcfa,beneficiary,sandbox)
    VALUES(${id},${row.id},${i.number},${kind},${amount},${fee},${beneficiary||null},true)`;
}
async function release(tx:Tx,row:EnrollmentRow,i:Installment,amounts:{session:Session;amount:number}[]){
  const total=row.snapshot.priceFcfa;
  let cumulative=row.installments.reduce((n,x)=>n+x.releasedFcfa,0);
  for(const {session,amount} of amounts){
    if(!amount)continue;
    if(!completedSession(session)||!session.teacherConfirmedBy)err("Prestation non validée.");
    const beneficiary=session.teacherConfirmedBy;
    const fee=feeForAmount(row.snapshot.feeTotalFcfa,total,cumulative+amount)-feeForAmount(row.snapshot.feeTotalFcfa,total,cumulative);
    await ledger(tx,row,i,"release",amount,beneficiary,fee,session.id);
    i.releasedFcfa+=amount;i.feeFcfa+=fee;cumulative+=amount;
  }
}
async function assertReleasePermitted(tx:Tx,row:EnrollmentRow){
  const c=await course(tx,row.course_id);
  if(!c||c.funds_frozen||c.moderation_status!=="ok")err("Formation suspendue : versements bloqués.");
  const t=await assertActive(tx,row.teacher_id);
  if(t.kyc_status!=="approuve")err("Vérification formateur requise.");
  const activeCenter=await tx.$queryRaw<{id:string}[]>`SELECT id::text FROM training_centers WHERE owner_id::text=${row.teacher_id} AND status='active' LIMIT 1`;
  if(!activeCenter[0])err("Centre du formateur indisponible : fonds réservés.");
}
async function releaseDueTranches(tx:Tx,row:EnrollmentRow){
  if(row.status!=="active"||row.dispute&&!row.dispute.resolvedAt)return;
  const all=row.sessions.every(completedSession);
  const due=row.installments.filter(i=>i.status==="reserved"&&(row.snapshot.releasePolicy==="completion"?all:trancheComplete(row.sessions,i.number)));
  if(due.length){
    await assertReleasePermitted(tx,row);
    for(const i of due){
      await release(tx,row,i,sessionAmounts(i,row.sessions));
      i.status="released";
      await event(tx,row,"system","release_tranche",{installment:i.number,amountFcfa:i.releasedFcfa,feeFcfa:i.feeFcfa,sandbox:true});
    }
  }
  if(all&&row.installments.every(i=>i.status==="released"))row.status="completed";
}
async function qualifiedReplacement(tx:Tx,row:EnrollmentRow,id:string):Promise<UserRow>{
  if(id===row.learner_id||id===row.teacher_id||!row.snapshot.categoryId)throw forbiddenError("Formateur de remplacement invalide.");
  assertPilot(id);
  const u=await assertActive(tx,id);
  if(u.kyc_status!=="approuve")throw forbiddenError("Formateur de remplacement non vérifié.");
  const candidates=await tx.$queryRaw<{id:string}[]>`SELECT c.id::text FROM courses c JOIN training_centers t ON c.center_id=t.id
    WHERE c.instructor_id::text=${id} AND t.owner_id::text=${id} AND t.status='active' AND c.category_id::text=${row.snapshot.categoryId}
    AND c.is_published AND c.moderation_status='ok' AND NOT c.funds_frozen LIMIT 1`;
  if(!candidates[0])throw forbiddenError("Le remplaçant doit proposer une formation publiée dans la même catégorie.");
  return u;
}
function paid(row:EnrollmentRow){return row.installments.some(i=>i.status!=="unpaid");}
async function resolveReassign(tx:Tx,row:EnrollmentRow,role:Role,actor:string,accept:boolean,proposalId:string,now:Date){
  const proposal=row.dispute?.proposal;
  if(row.status!=="reassignment_pending"||!proposal||proposal.decision!=="reassign"||!proposal.approvedAt||!proposal.newTeacherId||!(role==="learner"||role==="pendingTeacher"))err("Aucune proposition de réaffectation en cours.");
  if(proposal.proposedAt!==proposalId)err("La réaffectation a changé. Rechargez avant de donner votre accord.");
  if(!accept){
    await event(tx,row,actor,"decline_reassignment",{proposal});
    row.status="disputed";if(row.dispute)delete row.dispute.proposal;
    await notice(tx,row,row.learner_id,"dispute-opened","reassignment-declined:"+proposal.proposedAt);
    return;
  }
  await qualifiedReplacement(tx,row,proposal.newTeacherId);
  if(role==="learner")proposal.learnerAcceptedAt ||= now.toISOString();
  else proposal.teacherAcceptedAt ||= now.toISOString();
  await event(tx,row,actor,"accept_reassignment",{role});
  if(!proposal.learnerAcceptedAt||!proposal.teacherAcceptedAt)return;
  const previous=row.teacher_id;
  row.teacher_id=proposal.newTeacherId;
  row.status=paid(row)?"active":"awaiting_payment";
  if(row.dispute){row.dispute.resolvedAt=now.toISOString();row.dispute.resolution="reassign";}
  // Completed sessions keep the real performer. Unconfirmed sessions receive no
  // old teacher's link or assertions; replacement must submit a fresh schedule.
  for(const s of row.sessions.filter(x=>!completedSession(x))){
    s.meetingUrl="";
    delete s.teacherConfirmedAt;delete s.teacherConfirmedBy;delete s.learnerConfirmedAt;delete s.autoConfirmedAt;
    delete s.evidence;delete s.evidenceVerifiedAt;delete s.evidenceVerifiedBy;delete s.proposal;
  }
  if(paid(row))await ensureChat(tx,row);
  await event(tx,row,actor,"reassigned",{oldTeacher:previous,newTeacher:row.teacher_id});
  for(const u of [row.learner_id,row.teacher_id])await notice(tx,row,u,"reassigned","reassigned:"+proposal.proposedAt);
}
export async function actOnEnrollment(actor:string,id:string,action:Action,db:Db=prisma,now=new Date()){
  requireSandbox();
  assertPilot(actor);
  return db.$transaction(async tx=>{
    await requireSandboxRuntime(tx);
    const row=await lockEnrollment(tx,id);
    const role=roleOf(row,actor);
    assertPilot(actor,row.learner_id,row.teacher_id);
    await assertActive(tx,actor);
    if(action.action==="accept_reassignment"||action.action==="decline_reassignment"){
      await resolveReassign(tx,row,role,actor,action.action==="accept_reassignment",action.proposalId,now);
      await save(tx,row);
      // A declining invitee may no longer see the enrollment.
      if(role==="pendingTeacher"&&row.status==="disputed")return {id,status:row.status};
      return view(tx,row,roleOf(row,actor));
    }
    if(role==="pendingTeacher")throw forbiddenError();
    if(action.action==="sandbox_pay"){
      requireRole(role,"learner");
      const i=row.installments[action.installment-1];
      if(["reserved","released"].includes(i.status))return view(tx,row,role); // retry: never a second debit
      if(payableInstallment(row)!==action.installment)err("Cette tranche ne peut pas encore être réglée.");
      await assertReleasePermitted(tx,row);
      if(action.installment===1){
        row.sessions=createSchedule(row.snapshot.sessions,now);
        row.status="active";
      }else if(row.sessions.filter(s=>s.installment===2).some(s=>Date.parse(s.startAt)<now.getTime())){
        // Do not silently change accepted dates mid-course. Ask trainer for a report.
        err("Des séances de la deuxième tranche doivent être replanifiées avant le paiement.");
      }
      await ledger(tx,row,i,"reserve",i.amountFcfa);
      i.status="reserved";
      await event(tx,row,actor,"sandbox_pay",{installment:i.number,amountFcfa:i.amountFcfa,sandbox:true});
      if(action.installment===1){
        await ensureChat(tx,row);
        for(const u of [row.learner_id,row.teacher_id])await notice(tx,row,u,"enrolled","enrolled:"+i.number);
      }
      for(const u of [row.learner_id,row.teacher_id])await notice(tx,row,u,"tranche-paid","tranche-paid:"+i.number);
    }else if(action.action==="report_issue"){
      requireRole(role,"learner");
      if(!["active","completed","disputed"].includes(row.status)||!row.installments.some(i=>i.number===1&&["reserved","released"].includes(i.status)))err("Une première tranche financée est nécessaire.");
      if(row.status==="cancelled"||row.status==="reassignment_pending"||row.dispute&&!row.dispute.resolvedAt)err("Un dossier est déjà ouvert ou l’inscription est close.");
      if(action.sessionId)onlySession(row,action.sessionId);
      row.dispute={openedAt:now.toISOString(),openedBy:actor,reason:action.reason,...(action.sessionId?{sessionId:action.sessionId}:{})};
      row.status="disputed";
      await event(tx,row,actor,"report_issue",row.dispute);
      await notice(tx,row,role==="learner"?row.teacher_id:row.learner_id,"dispute-opened","dispute-opened:"+row.dispute.openedAt);
    }else{
      if(!("sessionId" in action))return err("Action invalide.");
      const s=onlySession(row,action.sessionId);
      if(action.action==="teacher_confirm"){
        requireRole(role,"teacher");
        if(s.teacherConfirmedAt)return view(tx,row,role);
        eligibleSession(row,s,now);
        if(!s.meetingUrl)err("La réunion doit être planifiée avant la confirmation.");
        await assertReleasePermitted(tx,row);
        s.teacherConfirmedAt=now.toISOString();s.teacherConfirmedBy=actor;s.evidence=action.evidence;
        await event(tx,row,actor,"teacher_confirm",{sessionId:s.id,evidence:s.evidence});
        await notice(tx,row,row.learner_id,"teacher-confirmed","teacher-confirmed:"+s.id+":"+s.teacherConfirmedAt);
      }else if(action.action==="learner_confirm"){
        requireRole(role,"learner");
        if(s.learnerConfirmedAt)return view(tx,row,role);
        eligibleSession(row,s,now);
        if(!s.teacherConfirmedAt)err("Le formateur doit d'abord confirmer la séance.");
        if(s.autoConfirmedAt)err("Cette séance a déjà fait l'objet d'une validation automatique.");
        s.learnerConfirmedAt=now.toISOString();
        await event(tx,row,actor,"learner_confirm",{sessionId:s.id});
        await notice(tx,row,row.teacher_id,"learner-confirmed","learner-confirmed:"+s.id);
        await releaseDueTranches(tx,row);
      }else if(action.action==="propose_reschedule"){
        requireRole(role,"teacher");
        if(row.status!=="active"||completedSession(s)||s.teacherConfirmedAt)err("Cette séance ne peut pas être modifiée.");
        const startAt=new Date(action.startAt).toISOString(),endAt=new Date(action.endAt).toISOString();
        if(Date.parse(startAt)<now.getTime()+30*60000||Date.parse(endAt)-Date.parse(startAt)!==s.durationMinutes*60000)err("Choisissez une nouvelle date à venir, avec la durée prévue.");
        let meetingUrl=s.meetingUrl;
        if(action.meetingUrl)try{meetingUrl=validatedMeetingUrl(action.meetingUrl,row.snapshot.platform)}catch{return invalid("Lien de réunion invalide.");}
        if(!meetingUrl)err("Ajoutez le nouveau lien de réunion.");
        const next={...s,startAt,endAt,meetingUrl};
        if(!checkSchedule(row.sessions.map(x=>x.id===s.id?next:x)))err("Le report chevauche une autre séance ou modifie l’ordre du programme. Décalez d’abord les séances ultérieures, de la dernière vers la première.");
        s.proposal={startAt,endAt,reason:action.reason,reasonCode:action.reasonCode,proposedAt:now.toISOString(),meetingUrl};
        await event(tx,row,actor,"propose_reschedule",{sessionId:s.id,proposal:s.proposal});
        await notice(tx,row,row.learner_id,"schedule-proposed","schedule-proposed:"+s.id+":"+s.proposal.proposedAt);
      }else if(action.action==="accept_reschedule"||action.action==="decline_reschedule"){
        requireRole(role,"learner");
        if(row.status!=="active"||!s.proposal||completedSession(s))err("Aucun report à traiter.");
        const p=s.proposal;
        if(p.proposedAt!==action.proposalId)err("Le report a changé. Rechargez la nouvelle proposition avant de répondre.");
        if(action.action==="accept_reschedule"){
          if(Date.parse(p.startAt)<now.getTime()+30*60000)err("Cette proposition est périmée. Demandez une nouvelle date.");
          const next={...s,startAt:p.startAt,endAt:p.endAt,meetingUrl:p.meetingUrl||s.meetingUrl};
          if(!checkSchedule(row.sessions.map(x=>x.id===s.id?next:x)))err("Le calendrier a changé. Demandez un nouveau report.");
          await event(tx,row,actor,"accept_reschedule",{sessionId:s.id,oldStartAt:s.startAt,oldEndAt:s.endAt,startAt:p.startAt,endAt:p.endAt,reason:p.reason,reasonCode:p.reasonCode||"autre"});
          s.startAt=p.startAt;s.endAt=p.endAt;s.meetingUrl=next.meetingUrl;
          await notice(tx,row,row.teacher_id,"schedule-changed","schedule-changed:"+s.id+":"+p.proposedAt);
          await notice(tx,row,row.learner_id,"schedule-changed","schedule-changed:"+s.id+":"+p.proposedAt);
        }else{
          await event(tx,row,actor,"decline_reschedule",{sessionId:s.id,proposal:p});
          await notice(tx,row,row.teacher_id,"schedule-declined","schedule-declined:"+s.id+":"+p.proposedAt);
        }
        delete s.proposal;
      }
    }
    await save(tx,row);
    return view(tx,row,role);
  },{timeout:15000});
}

export async function adminList(db:Db=prisma,id?:string){
  requireProtection();
  const rows=id?await db.$queryRaw<EnrollmentRow[]>`SELECT * FROM fortia_protection_enrollments WHERE id=${id}`:
    await db.$queryRaw<EnrollmentRow[]>`SELECT * FROM fortia_protection_enrollments ORDER BY CASE WHEN status IN ('disputed','reassignment_pending') THEN 0 ELSE 1 END, updated_at DESC LIMIT 150`;
  const result=[];
  for(let i=0;i<rows.length;i+=4)result.push(...await Promise.all(rows.slice(i,i+4).map(row=>view(db,row,"admin"))));
  return result;
}
const identity=(a:Admin)=>createHash("sha256").update(a.email.trim().toLowerCase()).digest("hex");
function reservedFunds(row:EnrollmentRow){return row.installments.filter(i=>i.status==="reserved").reduce((n,i)=>n+i.amountFcfa,0);}
function earnedFunds(row:EnrollmentRow){return row.installments.filter(i=>i.status==="reserved").reduce((n,i)=>n+sessionAmounts(i,row.sessions).filter(x=>completedSession(x.session)).reduce((a,x)=>a+x.amount,0),0);}
async function resolveRefund(tx:Tx,row:EnrollmentRow,targetRefund:number){
  const outstanding=reservedFunds(row),earned=earnedFunds(row);
  if(!Number.isSafeInteger(targetRefund)||targetRefund<outstanding-earned||targetRefund>outstanding)err("Le remboursement doit couvrir les prestations non confirmées et ne peut dépasser les fonds réservés.");
  let remainingRelease=outstanding-targetRefund;
  if(remainingRelease)await assertReleasePermitted(tx,row);
  for(const i of row.installments.filter(x=>x.status==="reserved")){
    const due=sessionAmounts(i,row.sessions).filter(x=>completedSession(x.session)).map(x=>{
      const amount=Math.min(x.amount,remainingRelease);remainingRelease-=amount;return {...x,amount};
    });
    await release(tx,row,i,due);
    const refund=i.amountFcfa-i.releasedFcfa;
    await ledger(tx,row,i,"refund",refund);
    i.refundedFcfa=refund;
    i.status=i.releasedFcfa?refund?"settled":"released":"refunded";
  }
  if(remainingRelease!==0)throw new Error("Unbalanced Fortia Protection settlement");
  row.status="cancelled";
}
export async function adminAct(admin:Admin,input:AdminAction,db:Db=prisma,now=new Date()){
  requireSandbox();
  if(!admin.email.trim()||!canWriteDomain(admin.role,"finance"))throw forbiddenError();
  return db.$transaction(async tx=>{
    await requireSandboxRuntime(tx);
    const row=await lockEnrollment(tx,input.id);
    assertPilot(row.learner_id,row.teacher_id);
    const activeIdentity=identity(admin);
    const participants=await Promise.all([user(tx,row.learner_id),user(tx,row.teacher_id),row.dispute?.proposal?.newTeacherId?user(tx,row.dispute.proposal.newTeacherId):null]);
    if(participants.some(p=>p&&(p.id===admin.id||p.email.trim().toLowerCase()===admin.email.trim().toLowerCase())))throw forbiddenError("Un participant au dossier ne peut pas prendre sa décision financière.");
    if(input.action==="verify_evidence"){
      if(row.status!=="active"||row.dispute&&!row.dispute.resolvedAt)err("Dossier bloqué.");
      const s=onlySession(row,input.sessionId);
      eligibleSession(row,s,now);
      if(!s.teacherConfirmedAt||!s.evidence||completedSession(s))err("Preuve à vérifier indisponible.");
      if(s.evidenceVerifiedAt)return view(tx,row,"admin");
      s.evidenceVerifiedAt=now.toISOString();s.evidenceVerifiedBy=admin.id;
      await event(tx,row,admin.id,"verify_evidence",{sessionId:s.id,reason:input.reason});
      await notice(tx,row,row.learner_id,"validation-open","validation-open:"+s.id+":"+s.evidenceVerifiedAt);
    }else if(input.action==="propose_resolution"){
      if(row.status!=="disputed"||!row.dispute||row.dispute.resolvedAt)err("Aucun litige ouvert.");
      if(row.dispute.proposal)err("Une proposition doit être traitée avant d'en soumettre une autre.");
      const proposal:Resolution={decision:input.decision,reason:input.reason,proposedAt:now.toISOString(),proposedBy:admin.id,adminIdentity:activeIdentity};
      if(input.decision==="refund"){
        const outstanding=reservedFunds(row),earned=earnedFunds(row),value=input.refundFcfa??outstanding;
        if(value<outstanding-earned||value>outstanding)err("Montant hors plafond : seules les sommes encore réservées sont remboursables.");
        proposal.refundFcfa=value;
      }else if(input.decision==="reassign"){
        if(!input.newTeacherId||!paid(row)||row.sessions.every(completedSession))err("Choisissez un remplaçant pour les séances restantes d’une inscription réglée.");
        const next=await qualifiedReplacement(tx,row,input.newTeacherId);
        proposal.newTeacherId=next.id;proposal.newTeacherName=next.name;
      }
      row.dispute.proposal=proposal;
      await event(tx,row,admin.id,"propose_resolution",proposal);
    }else{
      const dispute=row.dispute,proposal=dispute?.proposal;
      if(row.status!=="disputed"||!dispute||!proposal||dispute.resolvedAt||proposal.approvedAt)err("Aucune proposition ouverte.");
      if(proposal.proposedAt!==input.proposalId)err("La proposition a changé. Rechargez le dossier.");
      if(proposal.proposedBy===admin.id||proposal.adminIdentity===activeIdentity)throw forbiddenError("Un deuxième administrateur distinct doit examiner cette proposition.");
      if(input.action==="reject_resolution"){
        await event(tx,row,admin.id,"reject_resolution",{proposal,reason:input.reason});
        delete dispute.proposal;
      }else{
        proposal.approvedBy=admin.id;proposal.approvedAt=now.toISOString();
        await event(tx,row,admin.id,"approve_resolution",proposal);
        if(proposal.decision==="reassign"){
          if(!proposal.newTeacherId)err("Remplaçant absent.");
          await qualifiedReplacement(tx,row,proposal.newTeacherId);
          row.status="reassignment_pending";
          for(const id of [row.learner_id,proposal.newTeacherId])await notice(tx,row,id,"reassignment-proposed","reassignment-proposed:"+proposal.proposedAt);
        }else{
          if(proposal.decision==="refund")await resolveRefund(tx,row,proposal.refundFcfa??0);
          else{
            row.status=paid(row)?"active":"awaiting_payment";
            // A fresh validation opportunity after every freeze; old countdown is not reused.
            for(const s of row.sessions.filter(x=>!completedSession(x))){delete s.evidenceVerifiedAt;delete s.evidenceVerifiedBy;}
          }
          dispute.resolvedAt=now.toISOString();dispute.resolution=proposal.decision;
          if(proposal.decision==="resume")await releaseDueTranches(tx,row);
          for(const id of [row.learner_id,row.teacher_id])await notice(tx,row,id,"dispute-resolved","dispute-resolved:"+proposal.proposedAt);
        }
      }
    }
    await save(tx,row);
    return view(tx,row,"admin");
  },{timeout:15000});
}
export async function runProtectionMaintenance(now=new Date(),db:Db=prisma){
  if(!await protectionSandboxRuntimeEnabled(db))return {enabled:false,confirmed:0};
  const pilot=protectionSandboxParticipantFilter(),allowedIds=JSON.stringify(pilot.ids);
  const pending=await db.$queryRaw<{id:string}[]>`SELECT DISTINCT e.id FROM fortia_protection_enrollments e
    JOIN fortia_protection_notification_outbox n ON n.enrollment_id=e.id AND n.user_id=e.learner_id AND n.kind='validation-open'
    WHERE e.status='active' AND (${pilot.all} OR (lower(e.learner_id) IN (SELECT jsonb_array_elements_text(${allowedIds}::jsonb)) AND lower(e.teacher_id) IN (SELECT jsonb_array_elements_text(${allowedIds}::jsonb)))) AND n.inbox_created_at IS NOT NULL AND n.inbox_created_at <= ${new Date(now.getTime()-72*3600000)}
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(e.sessions) AS s WHERE s->>'evidenceVerifiedAt' IS NOT NULL AND s->>'learnerConfirmedAt' IS NULL AND s->>'autoConfirmedAt' IS NULL AND n.event_key='validation-open:'||(s->>'id')||':'||(s->>'evidenceVerifiedAt')) ORDER BY e.id LIMIT 100`;
  let confirmed=0, skipped=0;
  for(const {id} of pending){
    try{
      const count=await db.$transaction(async tx=>{
        await requireSandboxRuntime(tx);
        const row=await lockEnrollment(tx,id);
        if(!enrollmentPilotAllowed(row)||row.status!=="active"||row.dispute&&!row.dispute.resolvedAt)return 0;
        await assertActive(tx,row.learner_id);await assertReleasePermitted(tx,row);
        let done=0;
        for(const s of row.sessions){
          if(!s.evidenceVerifiedAt||!s.teacherConfirmedAt||completedSession(s)||s.proposal||row.sessions.slice(0,row.sessions.indexOf(s)).some(x=>!completedSession(x))||row.installments[s.installment-1].status!=="reserved")continue;
          const r=await tx.$queryRaw<{inbox_created_at:Date}[]>`SELECT inbox_created_at FROM fortia_protection_notification_outbox
            WHERE enrollment_id=${id} AND event_key=${"validation-open:"+s.id+":"+s.evidenceVerifiedAt} AND user_id=${row.learner_id} AND inbox_created_at IS NOT NULL`;
          if(!canAutoConfirm(s,r[0]?.inbox_created_at?.toISOString(),now))continue;
          s.autoConfirmedAt=now.toISOString();
          await event(tx,row,"system","auto_confirm",{sessionId:s.id,noticeAt:r[0].inbox_created_at,evidenceVerifiedAt:s.evidenceVerifiedAt});
          for(const userId of [row.learner_id,row.teacher_id])await notice(tx,row,userId,"auto-confirmed","auto-confirmed:"+s.id+":"+s.evidenceVerifiedAt);
          done++;
        }
        if(done){await releaseDueTranches(tx,row);await save(tx,row);}
        return done;
      },{timeout:15000});
      confirmed+=count;
    }catch(e){if(e instanceof AppError){skipped++;continue;}throw e;}
  }
  return {enabled:true,confirmed,skipped};
}
export async function getProtectionSupportContext(userId:string,enrollmentId:string,db:Db=prisma){
  if(!protectionEnabled())return null;await assertActive(db,userId);
  const row=(await db.$queryRaw<EnrollmentRow[]>`SELECT * FROM fortia_protection_enrollments WHERE id=${enrollmentId} AND (learner_id=${userId} OR teacher_id=${userId})`)[0];
  return row?{enrollmentId,learnerId:row.learner_id,teacherId:row.teacher_id,disputed:row.status==="disputed"||row.status==="reassignment_pending",courseTitle:row.snapshot.courseTitle}:null;
}

