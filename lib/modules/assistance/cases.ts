import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {effectiveEntitlement} from "@/lib/modules/payments/entitlements";
import { AppError, conflictError, forbiddenError, notFoundError } from "@/lib/server/errors";
import { deliverUserPush, type NotifyUserData } from "@/lib/services/notifyUser";
import {
  isAssistanceCategory, isAssistanceId, isAssistanceMime, MAX_ASSISTANCE_ATTACHMENT,
  validAssistanceStaffName,DEFAULT_ASSISTANCE_STAFF_NAME,type AssistanceStaffProfile,
  type AssistanceCategory, type AssistanceCase, type AssistanceEntry, type AssistanceRole,
} from "@/lib/shared/fortiaAssistance";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient;
export type AssistanceActor =
  | { type: "member"; id: string }
  | { type: "staff"; id: string; memberId: string; write: boolean };
type CaseRow = {
  id: string; owner_id: string; request_id: string; category: AssistanceCategory; subject: string;
  enrollment_id: string | null; purchase_course_id: string | null; purchase_order_id: string | null; instructor_id: string | null; invited_at: Date | null;
  status: "open" | "closed"; last_sender_role: AssistanceRole;
  closure_reason: string | null; created_at: Date; updated_at: Date;
};
type EnrollmentRow = {
  id: string; learner_id: string; teacher_id: string; status: string;
};
type EntryRow = {
  id: string; case_id: string; actor_id: string; actor_role: AssistanceRole;
  kind: "message" | "evidence" | "system"; body: string;
  shared_with_id: string | null; attachment_key: string | null;
  attachment_name: string | null; attachment_mime: string | null;
  attachment_size: number | null; attachment_sha256: string | null;
  created_at: Date; staff_display_name: string|null;
};
export type PrivateAttachment = { key: string; name: string; mime: string; size: number; sha256: string };
type Notice = { userId: string; id: string; data: NotifyUserData; pushAllowed: boolean };

function requireId(value: unknown, label = "Identifiant"): string {
  if (!isAssistanceId(value)) throw new AppError(400, "INVALID_ID", label + " invalide.");
  return value.toLowerCase();
}
function text(value: unknown, limit: number, label: string, required = true): string {
  if (typeof value !== "string" && value !== undefined) throw new AppError(400,"INVALID_INPUT", label + " invalide.");
  const result = typeof value === "string" ? value.trim() : "";
  if ((required && !result) || result.length > limit || result.includes("\u0000")) {
    throw new AppError(400, "INVALID_INPUT", label + " : maximum " + limit + " caractères.");
  }
  return result;
}
function openDispute(enrollment: EnrollmentRow | null) {
  return !!enrollment && ["disputed", "reassignment_pending"].includes(enrollment.status);
}
function toIso(value: Date | string) { return new Date(value).toISOString(); }

async function getEnrollment(tx: Tx, id: string | null, lock = false): Promise<EnrollmentRow | null> {
  if (!id) return null;
  const rows = await tx.$queryRaw<EnrollmentRow[]>(Prisma.sql`
    SELECT id, learner_id, teacher_id, status FROM fortia_protection_enrollments
      WHERE id = ${id}
      ${lock ? Prisma.sql`FOR SHARE` : Prisma.empty}
  `);
  return rows[0] || null;
}
function relatedEnrollment(row: CaseRow, enrollment: EnrollmentRow | null) {
  return enrollment && enrollment.learner_id === row.owner_id ? enrollment : null;
}
export function deriveAssistanceRole(actor: AssistanceActor, row: Pick<CaseRow,"owner_id"|"instructor_id"|"category">, enrollment: EnrollmentRow | null): AssistanceRole | null {
  if (actor.type === "staff") {
    // A staff member must not handle their own case or their own learner's dispute.
    if (actor.memberId && [row.owner_id, row.instructor_id, enrollment?.teacher_id].includes(actor.memberId)) return null;
    return "staff";
  }
  if (actor.id === row.owner_id) return "learner";
  if (row.category === "dispute" && row.instructor_id === actor.id && enrollment?.learner_id === row.owner_id && enrollment.teacher_id === actor.id) return "instructor";
  return null;
}
function canWrite(actor: AssistanceActor, role: AssistanceRole, row: CaseRow, enrollment: EnrollmentRow | null) {
  return row.status === "open" &&
    (actor.type !== "staff" || actor.write) &&
    (role !== "instructor" || openDispute(enrollment));
}
function canClose(actor: AssistanceActor, role: AssistanceRole, row: CaseRow, enrollment: EnrollmentRow | null) {
  return role !== "instructor" && canWrite(actor, role, row, enrollment) &&
    (row.category !== "dispute" || (!!enrollment && !openDispute(enrollment)));
}
function view(row: CaseRow, actor: AssistanceActor, role: AssistanceRole, enrollment: EnrollmentRow | null, lastShared?: {created_at: Date; actor_role: AssistanceRole} | null, ownerName?: string): AssistanceCase {
  const shared = !!(row.instructor_id && enrollment && enrollment.teacher_id === row.instructor_id);
  return {
    id: row.id, category: row.category,
    // Do not disclose the original private subject or timestamp to an invited third party.
    subject: role === "instructor" ? "Litige de formation" : row.subject,
    enrollmentId: row.enrollment_id, purchaseCourseId: row.purchase_course_id??null, purchaseOrderId: row.purchase_order_id??null, status: row.status, role,
    lastSenderRole: role === "instructor" ? (lastShared?.actor_role || "staff") : row.last_sender_role,
    createdAt: toIso(role === "instructor" ? row.invited_at || row.created_at : row.created_at),
    updatedAt: toIso(role === "instructor" ? lastShared?.created_at || row.invited_at || row.created_at : row.updated_at),
    invited: shared,
    instructorShared: shared && openDispute(enrollment),
    canInvite: actor.type === "staff" && actor.write && row.category === "dispute" && row.status === "open" &&
      openDispute(enrollment) && !!enrollment?.teacher_id && enrollment.teacher_id !== row.owner_id &&
      row.instructor_id !== enrollment.teacher_id,
    canWrite: canWrite(actor,role,row,enrollment),
    canClose: canClose(actor,role,row,enrollment),
    disputeState: !row.enrollment_id ? "none" : !enrollment ? "unknown" : openDispute(enrollment) ? "open" : row.category === "dispute" ? "resolved" : "none",
    closureReason: role === "instructor" ? null : row.closure_reason,
    ...(role === "staff" ? {ownerName: ownerName || "Compte client"} : {}),
  };
}
async function staffDisplayName(tx:Tx,actorId:string){
  const rows=await tx.$queryRaw<Array<{display_name:string}>>`
    SELECT display_name FROM fortia_assistance_staff_profiles WHERE admin_id=${actorId}
  `;
  return rows[0]?.display_name||DEFAULT_ASSISTANCE_STAFF_NAME;
}
export async function getAssistanceStaffProfile(actor:AssistanceActor,db:Db=prisma):Promise<AssistanceStaffProfile>{
  if(actor.type!=="staff")throw forbiddenError("Accès réservé au service clientèle.");
  return {displayName:await staffDisplayName(db,actor.id),writable:actor.write};
}
export async function setAssistanceStaffProfile(actor:AssistanceActor,input:Record<string,unknown>,db:Db=prisma):Promise<AssistanceStaffProfile>{
  if(actor.type!=="staff"||!actor.write)throw forbiddenError("Votre rôle ne permet pas de modifier le nom public.");
  if(Object.keys(input).some(key=>key!=="displayName")||!validAssistanceStaffName(input.displayName))
    throw new AppError(400,"INVALID_DISPLAY_NAME","Choisissez un nom public de 2 à 40 lettres, sans coordonnées ni appellation IA.");
  const displayName=input.displayName.trim().normalize("NFC");
  await db.$executeRaw`INSERT INTO fortia_assistance_staff_profiles(admin_id,display_name)
      VALUES(${actor.id},${displayName}) ON CONFLICT(admin_id) DO UPDATE SET display_name=EXCLUDED.display_name,updated_at=NOW()`;
  return {displayName,writable:true};
}
function entryView(row: EntryRow, actor: AssistanceActor, role: AssistanceRole): AssistanceEntry {
  return {
    id: row.id, kind: row.kind, role: row.actor_role, mine: row.actor_id === actor.id && row.actor_role === role,
    body: row.body, shared: !!row.shared_with_id,
    ...(row.kind!=="system"?{authorKind:"human" as const}:{}),
    ...(row.actor_role==="staff"&&row.kind!=="system"?{publicAuthorName:row.staff_display_name||DEFAULT_ASSISTANCE_STAFF_NAME}:{}),
    attachment: row.attachment_key ? {name:row.attachment_name!,mime:row.attachment_mime!,size:row.attachment_size!} : null,
    createdAt: toIso(row.created_at),
  };
}
async function authorizedCase(tx: Tx, actor: AssistanceActor, id: string, lock = false) {
  const caseId = requireId(id, "Dossier");
  const rows = await tx.$queryRaw<CaseRow[]>(Prisma.sql`
    SELECT * FROM fortia_assistance_cases WHERE id = ${caseId}
    ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}
  `);
  if (!rows[0]) throw notFoundError("Dossier introuvable.");
  const row = rows[0];
  const enrollment = relatedEnrollment(row, await getEnrollment(tx,row.enrollment_id,lock));
  const role = deriveAssistanceRole(actor,row,enrollment);
  // The same 404 applies to cases that do not exist and those the principal may not access.
  if (!role) throw notFoundError("Dossier introuvable.");
  return {row, enrollment, role};
}
async function latestShared(tx: Tx, row: CaseRow, role: AssistanceRole) {
  if (role !== "instructor") return null;
  const latest = await tx.$queryRaw<Array<{created_at: Date; actor_role: AssistanceRole}>>`
    SELECT created_at,actor_role FROM fortia_assistance_entries
      WHERE case_id=${row.id} AND shared_with_id=${row.instructor_id}
      ORDER BY created_at DESC, id DESC LIMIT 1
  `;
  return latest[0] || null;
}
async function ownerName(tx: Tx, row: CaseRow, role: AssistanceRole) {
  if (role !== "staff") return undefined;
  const result=await tx.$queryRaw<Array<{name:string}>>`SELECT name FROM users WHERE id::text=${row.owner_id}`;
  return result[0]?.name;
}
async function describe(tx: Tx, row: CaseRow, actor: AssistanceActor, role: AssistanceRole, enrollment: EnrollmentRow | null) {
  return view(row,actor,role,enrollment,await latestShared(tx,row,role),await ownerName(tx,row,role));
}

export async function listAssistanceCases(actor: AssistanceActor, page=0, status="all", db:Db=prisma, filters:{search?:string|null;enrollmentId?:string|null;courseId?:string|null}={}) {
  if (!Number.isInteger(page) || page<0 || page>1000 || !["all","open","closed","pending"].includes(status)) throw new AppError(400,"INVALID_PAGINATION","Filtre de dossier invalide.");
  const search=text(filters.search??"",120,"Recherche",false);
  const enrollmentFilter=filters.enrollmentId?requireId(filters.enrollmentId,"Inscription"):"";
  const courseFilter=filters.courseId?requireId(filters.courseId,"Formation"):"";
  const memberId = actor.type === "member" ? actor.id : actor.memberId;
  const staff = actor.type === "staff";
  type ListRow=CaseRow & {enrollment_learner_id:string|null;enrollment_teacher_id:string|null;enrollment_status:string|null;last_shared_at:Date|null;last_shared_role:AssistanceRole|null;owner_name:string|null};
  const rows=await db.$queryRaw<ListRow[]>(Prisma.sql`
    SELECT c.*, e.learner_id AS enrollment_learner_id,e.teacher_id AS enrollment_teacher_id,e.status AS enrollment_status,
      shared.created_at AS last_shared_at,shared.actor_role AS last_shared_role,
      CASE WHEN ${staff} THEN u.name ELSE NULL END AS owner_name
    FROM fortia_assistance_cases c
    LEFT JOIN fortia_protection_enrollments e ON e.id=c.enrollment_id AND e.learner_id=c.owner_id
    LEFT JOIN users u ON ${staff} AND u.id::text=c.owner_id
    LEFT JOIN LATERAL (
      SELECT created_at,actor_role FROM fortia_assistance_entries
      WHERE case_id=c.id AND shared_with_id=${memberId}
      ORDER BY created_at DESC,id DESC LIMIT 1
    ) shared ON NOT ${staff} AND c.owner_id<>${memberId}
    WHERE (${status} = 'all' OR c.status=${status} OR (${status}='pending' AND c.status='open' AND c.last_sender_role<>'staff'))
      AND (
        (${staff} = true AND (${memberId} = '' OR (c.owner_id<>${memberId} AND COALESCE(c.instructor_id,'')<>${memberId} AND COALESCE(e.teacher_id,'')<>${memberId})))
        OR (${staff} = false AND (c.owner_id=${memberId} OR (c.category='dispute' AND c.instructor_id=${memberId} AND e.teacher_id=${memberId})))
      )
      AND (${enrollmentFilter} = '' OR c.enrollment_id=${enrollmentFilter})
      AND (${courseFilter} = '' OR c.purchase_course_id=${courseFilter})
      -- An invited instructor cannot search text that was withheld from their view.
      AND (${search} = '' OR strpos(lower(CASE WHEN NOT ${staff} AND c.owner_id<>${memberId} THEN 'Litige de formation' ELSE c.subject END),lower(${search}))>0
        OR (${staff} AND strpos(lower(COALESCE(u.name,'')),lower(${search}))>0)
        OR c.id=${search}
        OR strpos(lower(CASE c.category WHEN 'account' THEN 'Mon compte' WHEN 'purchase' THEN 'Achat ou paiement' WHEN 'training' THEN 'Ma formation' WHEN 'dispute' THEN 'Litige de formation' ELSE 'Autre question' END),lower(${search}))>0)
    ORDER BY CASE WHEN ${staff} AND c.status='open' AND c.last_sender_role<>'staff' THEN 0 ELSE 1 END,
      CASE WHEN NOT ${staff} AND c.owner_id<>${memberId} THEN COALESCE(shared.created_at,c.invited_at) ELSE c.updated_at END DESC,c.id DESC
    LIMIT 51 OFFSET ${page*50}
  `);
  const cases: AssistanceCase[]=[];
  for(const row of rows.slice(0,50)){
    const enrollment=row.enrollment_id&&row.enrollment_learner_id&&row.enrollment_teacher_id&&row.enrollment_status?
      {id:row.enrollment_id,learner_id:row.enrollment_learner_id,teacher_id:row.enrollment_teacher_id,status:row.enrollment_status}:null;
    const role=deriveAssistanceRole(actor,row,enrollment);
    if(role)cases.push(view(row,actor,role,enrollment,row.last_shared_at&&row.last_shared_role?{created_at:row.last_shared_at,actor_role:row.last_shared_role}:null,row.owner_name||undefined));
  }
  return {cases, hasMore: rows.length>50, writable: actor.type === "member" || actor.write};
}

export async function getAssistanceCase(actor: AssistanceActor,id:string,page=0,db:Db=prisma) {
  if(!Number.isInteger(page)||page<0||page>1000) throw new AppError(400,"INVALID_PAGINATION","Page invalide.");
  return db.$transaction(async tx=>{
    // Locking makes access, invitation and content snapshot coherent.
    const {row,enrollment,role}=await authorizedCase(tx,actor,id,true);
    const entries = await tx.$queryRaw<EntryRow[]>(Prisma.sql`
      SELECT * FROM fortia_assistance_entries WHERE case_id=${row.id}
      ${role==="instructor"?Prisma.sql`AND shared_with_id=${actor.id}`:Prisma.empty}
      ORDER BY created_at DESC,id DESC LIMIT 101 OFFSET ${page*100}
    `);
    return {case: await describe(tx,row,actor,role,enrollment), entries:entries.slice(0,100).reverse().map(e=>entryView(e,actor,role)),hasMore:entries.length>100};
  });
}

async function insertEntry(tx:Tx,params:{caseId:string;actor:AssistanceActor;role:AssistanceRole;requestId:string;body:string;kind:EntryRow["kind"];sharedWith:string|null;attachment:PrivateAttachment|null}) {
  const {caseId,actor,role,requestId,body,kind,sharedWith,attachment}=params;
  const staffName=role==="staff"&&kind!=="system"&&actor.type==="staff"?await staffDisplayName(tx,actor.id):null;
  const rows=await tx.$queryRaw<EntryRow[]>`
    INSERT INTO fortia_assistance_entries(id,case_id,actor_id,actor_role,request_id,body,kind,shared_with_id,
      attachment_key,attachment_name,attachment_mime,attachment_size,attachment_sha256,staff_display_name)
    VALUES(${randomUUID()},${caseId},${actor.id},${role},${requestId},${body},${kind},${sharedWith},
      ${attachment?.key || null},${attachment?.name || null},${attachment?.mime || null},${attachment?.size || null},${attachment?.sha256 || null},${staffName})
    ON CONFLICT(case_id,actor_id,actor_role,request_id) DO NOTHING RETURNING *
  `;
  if(rows[0]) return {entry:rows[0],created:true};
  const existing = await tx.$queryRaw<EntryRow[]>`
    SELECT * FROM fortia_assistance_entries WHERE case_id=${caseId} AND actor_id=${actor.id} AND actor_role=${role} AND request_id=${requestId}
  `;
  if(!existing[0]) throw conflictError("Envoi concurrent. Réessayez.");
  return {entry:existing[0],created:false};
}

async function stageNotices(tx:Tx,caseId:string,userIds:string[],title="Nouveau message de Fortia Assistance"):Promise<Notice[]> {
  const recipients=[...new Set(userIds)].filter(Boolean);
  const notices:Notice[]=[];
  for(const userId of recipients){
    const rows=await tx.$queryRaw<Array<{id:string;is_active:boolean;account_status:string;is_demo:boolean}>>`
      SELECT id::text AS id,is_active,account_status,is_demo FROM users WHERE id::text=${userId}
    `;
    if(!rows[0]?.is_active||rows[0].account_status!=="active")continue;
    const data={title,message:"Ouvrez votre dossier privé dans Fortia Hub.",type:"info" as const,linkTab:"assistance:"+caseId};
    // In-app notice and entry commit together, and repeated request IDs cannot duplicate them.
    const notification=await tx.notification.create({data:{id:randomUUID(),userId,title:data.title,message:data.message,type:data.type,linkTab:data.linkTab,isGlobal:false,isRead:false},select:{id:true}});
    notices.push({userId,id:notification.id,data,pushAllowed:!rows[0].is_demo});
  }
  return notices;
}
async function sendNotices(notices:Notice[]){
  // No outbound deliveries in sandbox/test unless the deployment explicitly enables support push.
  if(process.env.FORTIA_PROTECTION_PUSH_ENABLED!=="true"||process.env.NODE_ENV==="test")return;
  await Promise.allSettled(notices.filter(n=>n.pushAllowed).map(n=>deliverUserPush(n.userId,n.data,n.id)));
}

/** Exact paid order + positive course line + validated payment + active entitlement.
 * No client order ID, email, price or claim is trusted. Read only, no money movement. */
async function verifiedCoursePurchase(tx:Tx,ownerId:string,courseId:string,lock=false):Promise<string|null>{
  type Right=Parameters<typeof effectiveEntitlement>[0];
  const rows=await tx.$queryRaw<Right[]>(Prisma.sql`
    SELECT e.user_id AS "userId",e.resource_type AS "resourceType",e.resource_id AS "resourceId",
      e.source,e.metadata,e.order_id AS "orderId",e.payment_id AS "paymentId",
      e.status,e.starts_at AS "startsAt",e.expires_at AS "expiresAt"
    FROM entitlements e
    JOIN marketplace_orders o ON o.id::text=e.order_id::text AND o.buyer_user_id::text=e.user_id::text
    JOIN marketplace_order_items i ON i.order_id::text=o.id::text AND i.item_type='course' AND i.resource_id::text=e.resource_id::text
    JOIN payment_transactions p ON p.id::text=e.payment_id::text AND p.user_id::text=e.user_id::text AND p.order_id::text=o.id::text
    WHERE e.user_id::text=${ownerId} AND e.resource_type='course' AND e.resource_id::text=${courseId}
      AND o.status::text='Paye' AND o.paid_at IS NOT NULL AND o.total_minor>0 AND i.total_minor>0
      AND p.status::text='Valide' AND p.amount_minor>0
    LIMIT 1 ${lock?Prisma.sql`FOR SHARE OF e,o,i,p`:Prisma.empty}
  `);
  const row=rows[0];
  return row?.orderId&&await effectiveEntitlement(row,tx,false)?row.orderId:null;
}
export async function coursePurchaseEligibility(actor:AssistanceActor,course:unknown,db:Db=prisma){
  const courseId=requireId(course,"Formation");
  if(actor.type!=="member")return false;
  return !!(await verifiedCoursePurchase(db,actor.id,courseId));
}

export async function createAssistanceCase(actor: AssistanceActor,input:Record<string,unknown>,db:Db=prisma) {
  if(actor.type!=="member") throw forbiddenError("Créez votre demande depuis votre compte client.");
  const requestId=requireId(input.requestId,"Référence de demande");
  const category=input.category;
  if(!isAssistanceCategory(category))throw new AppError(400,"INVALID_CATEGORY","Choisissez un motif.");
  const subject=text(input.subject,120,"Objet");
  const body=text(input.body,4000,"Message");
  const enrollmentId=input.enrollmentId?requireId(input.enrollmentId,"Inscription"):null;
  const purchaseCourseId=input.courseId!==undefined?requireId(input.courseId,"Formation"):null;
  if(input.orderId!==undefined)throw new AppError(400,"INVALID_INPUT","La commande est déterminée par le serveur.");
  if(purchaseCourseId&&(enrollmentId||category!=="training"))throw new AppError(400,"INVALID_CONTEXT","Choisissez le contexte de la formation.");
  if(category==="dispute"&&!enrollmentId)throw new AppError(400,"PROTECTION_REQUIRED","Déclarez d'abord le litige depuis le suivi de formation.");
  return db.$transaction(async tx=>{
    // An authenticated account can only link its own immutable protected enrollment.
    const enrollment=await getEnrollment(tx,enrollmentId,true);
    if(enrollmentId&&(!enrollment||enrollment.learner_id!==actor.id))throw notFoundError("Inscription introuvable.");
    const prior=await tx.$queryRaw<CaseRow[]>`
      SELECT c.* FROM fortia_assistance_cases c WHERE c.owner_id=${actor.id}
        AND (c.request_id=${requestId} OR EXISTS(
          SELECT 1 FROM fortia_assistance_entries e WHERE e.case_id=c.id
          AND e.actor_id=${actor.id} AND e.actor_role='learner' AND e.request_id=${requestId}
        ))
      ORDER BY CASE WHEN c.request_id=${requestId} THEN 0 ELSE 1 END,c.created_at DESC LIMIT 1
    `;
    if(prior[0]) {
      // A retry always returns the original case instead of binding a different enrollment.
      const original=relatedEnrollment(prior[0],await getEnrollment(tx,prior[0].enrollment_id));
      return {case:await describe(tx,prior[0],actor,"learner",original),created:false};
    }
    if(category==="dispute"&&!openDispute(enrollment))throw conflictError("Aucun litige ouvert pour cette inscription. Déclarez le problème dans Fortia Protection.");
    const purchaseOrderId=purchaseCourseId?await verifiedCoursePurchase(tx,actor.id,purchaseCourseId,true):null;
    if(purchaseCourseId&&!purchaseOrderId)throw notFoundError("Achat de formation introuvable ou accès non actif.");
    const id=randomUUID();
    const inserted=await tx.$queryRaw<CaseRow[]>`
      INSERT INTO fortia_assistance_cases(id,owner_id,request_id,category,subject,enrollment_id,purchase_course_id,purchase_order_id)
      VALUES(${id},${actor.id},${requestId},${category},${subject},${enrollmentId},${purchaseCourseId},${purchaseOrderId})
      ON CONFLICT DO NOTHING RETURNING *
    `;
    let row=inserted[0];
    if(!row){
      const existing=await tx.$queryRaw<CaseRow[]>`
        SELECT * FROM fortia_assistance_cases WHERE owner_id=${actor.id} AND
        (request_id=${requestId} OR (${category}='dispute' AND status='open' AND category='dispute' AND enrollment_id=${enrollmentId})
          OR (status='open' AND purchase_course_id=${purchaseCourseId} AND purchase_order_id=${purchaseOrderId}))
        ORDER BY CASE WHEN request_id=${requestId} THEN 0 ELSE 1 END LIMIT 1 FOR UPDATE
      `;
      row=existing[0];
      if(!row)throw conflictError("Création concurrente. Réessayez.");
      const original=relatedEnrollment(row,await getEnrollment(tx,row.enrollment_id));
      // Distinct submission into a still-open contextual dossier must not drop the
      // new customer's text. Exact request replay remains idempotent.
      if(row.request_id!==requestId&&row.status==="open"){
        const saved=await insertEntry(tx,{caseId:row.id,actor,role:"learner",requestId,body,kind:"message",sharedWith:null,attachment:null});
        if(saved.created){
          const updated=await tx.$queryRaw<CaseRow[]>`UPDATE fortia_assistance_cases SET updated_at=NOW(),last_sender_role='learner' WHERE id=${row.id} RETURNING *`;
          row=updated[0]||row;
        }
      }
      return {case:await describe(tx,row,actor,"learner",original),created:false};
    }
    await insertEntry(tx,{caseId:row.id,actor,role:"learner",requestId,body,kind:"message",sharedWith:null,attachment:null});
    return {case:await describe(tx,row,actor,"learner",enrollment),created:true};
  });
}
export function validateAssistanceAttachment(attachment:PrivateAttachment,caseId:string){
  if(!attachment.key.startsWith("support-evidence/"+caseId+"/")||
     !/^support-evidence\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.(jpg|png|webp|pdf)$/.test(attachment.key)||
     !isAssistanceMime(attachment.mime)||!Number.isInteger(attachment.size)||attachment.size<1||
     attachment.size>MAX_ASSISTANCE_ATTACHMENT||!attachment.name||attachment.name.length>150||
     !/^[a-f0-9]{64}$/.test(attachment.sha256)) throw new AppError(400,"INVALID_ATTACHMENT","Justificatif invalide.");
}
export async function assertAssistanceCanSend(actor:AssistanceActor,id:string,db:Db=prisma){
  const {row,role,enrollment}=await authorizedCase(db,actor,id);
  if(!canWrite(actor,role,row,enrollment))throw forbiddenError("Ce dossier ne permet plus l'envoi de messages.");
}

export async function sendAssistanceEntry(actor:AssistanceActor,id:string,input:Record<string,unknown>,attachment:PrivateAttachment|null=null,db:Db=prisma) {
  if(["authorKind","publicAuthorName","staffDisplayName","actorId","role"].some(key=>Object.hasOwn(input,key)))
    throw new AppError(400,"INVALID_AUTHOR","L'identité du conseiller est déterminée par le serveur.");
  const requestId=requireId(input.requestId,"Référence de message");
  const body=text(input.body,4000,"Message",!attachment);
  const kind=attachment||input.kind==="evidence"?"evidence":"message";
  if(input.kind!==undefined&&input.kind!=="message"&&input.kind!=="evidence")throw new AppError(400,"INVALID_KIND","Type de message invalide.");
  const share=input.shared===true;
  if(input.shared!==undefined&&typeof input.shared!=="boolean")throw new AppError(400,"INVALID_SHARE","Visibilité invalide.");
  const result=await db.$transaction(async tx=>{
    const {row,enrollment,role}=await authorizedCase(tx,actor,id,true);
    if(attachment)validateAssistanceAttachment(attachment,row.id);
    const dedup=await tx.$queryRaw<EntryRow[]>`
      SELECT * FROM fortia_assistance_entries WHERE case_id=${row.id} AND actor_id=${actor.id} AND actor_role=${role} AND request_id=${requestId}
    `;
    if(dedup[0])return {entry:entryView(dedup[0],actor,role),created:false,notices:[] as Notice[]};
    if(!canWrite(actor,role,row,enrollment))throw forbiddenError("Ce dossier ne permet plus l'envoi de messages.");
    let sharedWith:string|null=null;
    if(role==="instructor"||share){
      if(!row.instructor_id||enrollment?.teacher_id!==row.instructor_id||!openDispute(enrollment))
        throw conflictError("Aucun formateur invité dans ce litige ouvert.");
      sharedWith=row.instructor_id;
    }
    const saved=await insertEntry(tx,{caseId:row.id,actor,role,requestId,body,kind,sharedWith,attachment});
    if(!saved.created)return {entry:entryView(saved.entry,actor,role),created:false,notices:[] as Notice[]};
    await tx.$executeRaw`UPDATE fortia_assistance_cases SET updated_at=NOW(),last_sender_role=${role} WHERE id=${row.id}`;
    const recipients:string[]=[];
    if(role!=="learner")recipients.push(row.owner_id);
    if(sharedWith&&role!=="instructor")recipients.push(sharedWith);
    const notices=await stageNotices(tx,row.id,recipients);
    return {entry:entryView(saved.entry,actor,role),created:true,notices};
  });
  await sendNotices(result.notices);
  return {entry:result.entry,created:result.created};
}
export async function inviteAssistanceInstructor(actor:AssistanceActor,id:string,db:Db=prisma){
  if(actor.type!=="staff"||!actor.write)throw forbiddenError("Seul le service clientèle habilité peut inviter le formateur.");
  const result=await db.$transaction(async tx=>{
    const {row,enrollment,role}=await authorizedCase(tx,actor,id,true);
    if(role!=="staff"||row.category!=="dispute"||row.status!=="open"||!openDispute(enrollment)||!enrollment||
       !enrollment.teacher_id||enrollment.teacher_id===row.owner_id)throw conflictError("Aucun formateur associé à un litige ouvert.");
    const teacher=await tx.$queryRaw<Array<{is_active:boolean;account_status:string}>>`
      SELECT is_active,account_status FROM users WHERE id::text=${enrollment.teacher_id}
    `;
    if(!teacher[0]?.is_active||teacher[0].account_status!=="active")throw conflictError("Le compte formateur n'est pas disponible.");
    if(row.instructor_id===enrollment.teacher_id)return {invited:true,created:false,notices:[] as Notice[]};
    await tx.$executeRaw`
      UPDATE fortia_assistance_cases SET instructor_id=${enrollment.teacher_id},invited_by=${actor.id},invited_at=NOW(),updated_at=NOW(),last_sender_role='staff'
      WHERE id=${row.id}
    `;
    await insertEntry(tx,{caseId:row.id,actor,role:"staff",requestId:randomUUID(),body:"Le service clientèle a invité le formateur. Seuls les nouveaux messages explicitement partagés lui sont visibles.",kind:"system",sharedWith:enrollment.teacher_id,attachment:null});
    const notices=await stageNotices(tx,row.id,[row.owner_id,enrollment.teacher_id],"Invitation à un dossier Fortia Assistance");
    return {invited:true,created:true,notices};
  });
  await sendNotices(result.notices);
  return {invited:result.invited,created:result.created};
}
export async function closeAssistanceCase(actor:AssistanceActor,id:string,input:Record<string,unknown>,db:Db=prisma) {
  const reason=text(input.reason,1000,"Motif de clôture");
  const result=await db.$transaction(async tx=>{
    const {row,enrollment,role}=await authorizedCase(tx,actor,id,true);
    if(role==="instructor"||(actor.type==="staff"&&!actor.write))throw forbiddenError("Vous ne pouvez pas clôturer ce dossier.");
    if(row.status==="closed")return {closed:true,notices:[] as Notice[]};
    if(!canClose(actor,role,row,enrollment))throw conflictError("Le litige de formation reste ouvert. Une décision Fortia Protection doit précéder la clôture du dossier.");
    await tx.$executeRaw`
      UPDATE fortia_assistance_cases SET status='closed',closed_by=${actor.id},closed_at=NOW(),closure_reason=${reason},updated_at=NOW(),last_sender_role=${role} WHERE id=${row.id}
    `;
    await insertEntry(tx,{caseId:row.id,actor,role,requestId:randomUUID(),body:"Dossier d'assistance clôturé : "+reason,kind:"system",sharedWith:null,attachment:null});
    const notices=await stageNotices(tx,row.id,role==="staff"?[row.owner_id]:[],"Dossier Fortia Assistance clôturé");
    return {closed:true,notices};
  });
  await sendNotices(result.notices);
  return {closed:result.closed};
}
export async function getAssistanceAttachment(actor:AssistanceActor,caseId:string,entryId:string,db:Db=prisma):Promise<PrivateAttachment>{
  const id=requireId(entryId,"Justificatif");
  return db.$transaction(async tx=>{
    const {row,role}=await authorizedCase(tx,actor,caseId,true);
    const result=await tx.$queryRaw<EntryRow[]>(Prisma.sql`
      SELECT * FROM fortia_assistance_entries WHERE id=${id} AND case_id=${row.id} AND attachment_key IS NOT NULL
      ${role==="instructor"?Prisma.sql`AND shared_with_id=${actor.id}`:Prisma.empty}
    `);
    if(!result[0]?.attachment_key)throw notFoundError("Justificatif introuvable.");
    const entry=result[0];
    const attachment={key:entry.attachment_key!,name:entry.attachment_name!,mime:entry.attachment_mime!,size:entry.attachment_size!,sha256:entry.attachment_sha256!};
    validateAssistanceAttachment(attachment,row.id);
    return attachment;
  });
}
