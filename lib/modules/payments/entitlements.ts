// ============================================================
// FORTIA HUB — ENTITLEMENTS (source de vérité des droits)
// ------------------------------------------------------------
// Les droits sont accordés UNIQUEMENT par des événements serveur :
// paiement confirmé, abonnement actif, décision admin ou migration.
// Aucune route ne doit lire un identifiant client pour accorder un accès.
// ============================================================

import { Prisma, type Entitlement } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {internalSandboxRuntimeAllowed} from "./internalSandbox";
import {AppError} from "@/lib/server/errors";

/** Client Prisma global ou transaction interactive (écritures atomiques). */
export type EntitlementDb = Prisma.TransactionClient | typeof prisma;

export type ResourceType =
  | "course"
  | "product"
  | "subscription"
  | "storage"
  | "service"
  | "feature";

export interface GrantEntitlementInput {
  userId: string;
  resourceType: ResourceType;
  resourceId: string;
  source: string;
  orderId?: string | null;
  subscriptionId?: string | null;
  paymentId?: string | null;
  expiresAt?: Date | null;
  metadata?: Record<string, unknown>;
}

type Right = Pick<Entitlement,"userId"|"resourceType"|"resourceId"|"source"|"metadata"|"orderId"|"paymentId"|"status"|"startsAt"|"expiresAt">;
const explicitlyPilot = (row: Right) => row.source==="internal_sandbox" || (row.metadata as {internalPilot?:unknown}|null)?.internalPilot===true;
type LinkedPayment={id:string;userId:string|null;orderId:string|null;provider:string;status:string;gatewayResponse:unknown};
const paymentSelect={id:true,userId:true,orderId:true,provider:true,status:true,gatewayResponse:true} as const;
async function sandboxPayment(row:Right,db:EntitlementDb):Promise<LinkedPayment|null>{
  if(row.paymentId)return db.paymentTransaction.findUnique({where:{id:row.paymentId},select:paymentSelect});
  if(!row.orderId||explicitlyPilot(row))return null;
  const linked=await db.paymentTransaction.findMany({where:{orderId:row.orderId,userId:row.userId,status:{in:["Valide","Rembourse"]}},select:paymentSelect});
  return linked.length===1?linked[0]:null;
}
async function sandboxPaymentClass(p:LinkedPayment|null,db:EntitlementDb):Promise<boolean>{
  if(!p)return false;
  const mode=(p.gatewayResponse as {fortiaPaymentMode?:unknown}|null)?.fortiaPaymentMode;
  if(p.provider==="sandbox")return true;
  if(mode==="sandbox")return true;
  if(mode==="live")return false;
  const attested=await db.$queryRaw<{n:number}[]>`SELECT 1 AS n FROM fortia_sandbox_payment_attestations WHERE payment_id=${p.id} AND order_id=${p.orderId} AND sandbox=true LIMIT 1`;
  return attested.length>0;
}
export async function isSandboxEntitlement(row:Right,db:EntitlementDb=prisma):Promise<boolean>{
  return explicitlyPilot(row)||await sandboxPaymentClass(await sandboxPayment(row,db),db);
}
/** No paid-order fallback may bypass a revoked right or a proven sandbox purchase. */
export async function legacySandboxCourse(userId:string,courseId:string,db:EntitlementDb=prisma):Promise<boolean>{
  const records=await db.paymentTransaction.findMany({where:{userId,status:{in:["Valide","Rembourse"]},order:{buyerUserId:userId,items:{some:{itemType:"course",resourceId:courseId}}}},select:paymentSelect});
  if(!records.length)return false;
  const modes=await Promise.all(records.map(p=>sandboxPaymentClass(p,db)));
  return modes.some(Boolean)&&modes.every(Boolean);
}
/** Marker alone cannot confer access: require exact owner/order and validated payment. */
export async function sandboxEntitlementPaymentId(row:Right,db:EntitlementDb=prisma):Promise<string|null>{
  const p=await sandboxPayment(row,db);
  return p&&await sandboxPaymentClass(p,db)&&p.status==="Valide"&&p.userId===row.userId&&!!row.orderId&&p.orderId===row.orderId?p.id:null;
}
export async function effectiveEntitlement(row:Right,db:EntitlementDb=prisma,lock=false,at=new Date()):Promise<boolean>{
  if(row.status!=="active"||row.startsAt>at||(row.expiresAt&&row.expiresAt<=at))return false;
  if(!await isSandboxEntitlement(row,db))return true;
  if(!["course","product"].includes(row.resourceType)||!await sandboxEntitlementPaymentId(row,db))return false;
  if(!explicitlyPilot(row)&&process.env.NODE_ENV!=="production"&&process.env.FORTIA_PROTECTION_PREPROD_ENABLED!=="true")return process.env.PAYMENTS_LIVE_ENABLED!=="true";
  if(!await internalSandboxRuntimeAllowed(row.userId,db,lock))return false;
  const user=await db.user.findUnique({where:{id:row.userId},select:{isActive:true,accountStatus:true}});
  return user?.isActive===true&&user.accountStatus==="active";
}

/**
 * Vérifie un droit actif à un instant donné.
 * Un droit suspendu, révoqué, expiré ou pas encore commencé est refusé.
 */
export async function hasEntitlement(
  userId: string | null | undefined,
  resourceType: ResourceType,
  resourceId: string | null | undefined,
  at: Date = new Date()
): Promise<boolean> {
  if (!userId || !resourceId) return false;

  const row = await prisma.entitlement.findUnique({
    where: {
      userId_resourceType_resourceId: { userId, resourceType, resourceId },
    },
  });

  if (!row) return false;
  return effectiveEntitlement(row,prisma,false,at);
}

/**
 * Accorde (ou réactive) un droit. Idempotent : un même droit n'est jamais
 * dupliqué grâce à la contrainte unique (userId, resourceType, resourceId).
 */
export async function grantEntitlement(
  input: GrantEntitlementInput,
  db: EntitlementDb = prisma
) {
  const expiresAt = input.expiresAt ?? null;
  const metadata = input.metadata ?? {};
  const now = new Date();

  const pilot=input.source==="internal_sandbox"||metadata.internalPilot===true;
  if(pilot){
    const candidate={...input,metadata:metadata as Prisma.JsonValue,orderId:input.orderId??null,paymentId:input.paymentId??null,status:"active" as const,startsAt:now,expiresAt};
    if(!await effectiveEntitlement(candidate,db,true))throw new AppError(403,"PILOT_ACCESS","Droit de test indisponible.");
    const previous=await db.entitlement.findUnique({where:{userId_resourceType_resourceId:{userId:input.userId,resourceType:input.resourceType,resourceId:input.resourceId}}});
    if(previous&&!await isSandboxEntitlement(previous,db))throw new AppError(409,"EXISTING_RIGHT","Un droit existant ne peut être remplacé par un test.");
    if(!previous&&input.resourceType==="course"&&await db.courseEnrollment.findUnique({where:{userId_courseId:{userId:input.userId,courseId:input.resourceId}}}))throw new AppError(409,"EXISTING_RIGHT","Inscription existante.");
  }
  const row = await db.entitlement.upsert({
    where: {
      userId_resourceType_resourceId: {
        userId: input.userId,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
      },
    },
    create: {
      userId: input.userId,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      status: "active",
      source: input.source,
      orderId: input.orderId || null,
      subscriptionId: input.subscriptionId || null,
      paymentId: input.paymentId || null,
      startsAt: now,
      expiresAt,
      metadata: metadata as never,
    },
    update: {
      status: "active",
      source: input.source,
      orderId: input.orderId || null,
      subscriptionId: input.subscriptionId || null,
      paymentId: input.paymentId || null,
      startsAt: now,
      expiresAt,
      revokedAt: null,
      metadata: metadata as never,
    },
  });

  if(!pilot)await syncLegacyAccessCache(input.userId, input.resourceType, input.resourceId, true, db);
  return row;
}

export async function suspendEntitlement(
  userId: string,
  resourceType: ResourceType,
  resourceId: string,
  db: EntitlementDb = prisma
) {
  return db.entitlement.updateMany({
    where: { userId, resourceType, resourceId, status: "active" },
    data: { status: "suspended" },
  });
}

/** Révoque un droit précis et retire le cache d'affichage (tableaux legacy). */
export async function revokeEntitlement(
  userId: string,
  resourceType: ResourceType,
  resourceId: string,
  db: EntitlementDb = prisma
) {
  const result = await db.entitlement.updateMany({
    where: { userId, resourceType, resourceId, status: { in: ["active", "suspended"] } },
    data: { status: "revoked", revokedAt: new Date() },
  });
  if (result.count > 0) {
    await syncLegacyAccessCache(userId, resourceType, resourceId, false, db);
  }
  return result;
}

/** Révoque tous les droits accordés par un paiement (remboursement). */
export async function revokeEntitlementsByPayment(
  paymentId: string,
  db: EntitlementDb = prisma
) {
  const rows = await db.entitlement.findMany({
    where: { paymentId, status: { in: ["active", "suspended"] } },
    select: { userId: true, resourceType: true, resourceId: true },
  });
  if (rows.length === 0) return 0;

  const updated = await db.entitlement.updateMany({
    where: { paymentId, status: { in: ["active", "suspended"] } },
    data: { status: "revoked", revokedAt: new Date() },
  });

  for (const row of rows) {
    await syncLegacyAccessCache(
      row.userId,
      row.resourceType as ResourceType,
      row.resourceId,
      false,
      db
    );
  }
  return updated.count;
}

/**
 * Révoque aussi les droits rattachés à la COMMANDE (y compris ceux créés avant
 * l'ajout du lien paymentId, par migration). Utilisé lors d'un remboursement total.
 */
export async function revokeEntitlementsByOrder(
  orderId: string,
  db: EntitlementDb = prisma
) {
  const rows = await db.entitlement.findMany({
    where: { orderId, status: { in: ["active", "suspended"] } },
    select: { userId: true, resourceType: true, resourceId: true },
  });
  if (rows.length === 0) return 0;

  const updated = await db.entitlement.updateMany({
    where: { orderId, status: { in: ["active", "suspended"] } },
    data: { status: "revoked", revokedAt: new Date() },
  });

  for (const row of rows) {
    await syncLegacyAccessCache(
      row.userId,
      row.resourceType as ResourceType,
      row.resourceId,
      false,
      db
    );
  }
  return updated.count;
}

/** Révoque les droits liés à un abonnement (expiration / annulation). */
export async function revokeEntitlementsBySubscription(
  subscriptionId: string,
  db: EntitlementDb = prisma
) {
  const rows = await db.entitlement.findMany({
    where: { subscriptionId, status: { in: ["active", "suspended"] } },
    select: { userId: true, resourceType: true, resourceId: true },
  });
  if (rows.length === 0) return 0;

  const updated = await db.entitlement.updateMany({
    where: { subscriptionId, status: { in: ["active", "suspended"] } },
    data: { status: "revoked", revokedAt: new Date() },
  });
  for (const row of rows) {
    await syncLegacyAccessCache(
      row.userId,
      row.resourceType as ResourceType,
      row.resourceId,
      false,
      db
    );
  }
  return updated.count;
}

/** Expire les droits temporaires arrivés à échéance (job de maintenance). */
export async function expireEntitlements(
  now: Date = new Date(),
  db: EntitlementDb = prisma
): Promise<number> {
  const rows = await db.entitlement.findMany({
    where: { status: "active", expiresAt: { lte: now } },
    select: { userId: true, resourceType: true, resourceId: true },
  });
  if (rows.length === 0) return 0;

  const updated = await db.entitlement.updateMany({
    where: { status: "active", expiresAt: { lte: now } },
    data: { status: "expired" },
  });
  for (const row of rows) {
    await syncLegacyAccessCache(
      row.userId,
      row.resourceType as ResourceType,
      row.resourceId,
      false,
      db
    );
  }
  return updated.count;
}


export async function listEntitlements(userId: string) {
  const rows = await prisma.entitlement.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
  return Promise.all(rows.map(async (row) => ({
    id: row.id,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    status: row.status,
    source: row.source,
    startsAt: row.startsAt,
    expiresAt: row.expiresAt,
    active:await effectiveEntitlement(row),
  })));
}

/**
 * Cache d'affichage (tableaux historiques) : n'accorde AUCUN droit.
 * Il permet uniquement à l'ancienne interface de refléter les entitlements.
 */
async function syncLegacyAccessCache(
  userId: string,
  resourceType: ResourceType,
  resourceId: string,
  grant: boolean,
  db: EntitlementDb = prisma
): Promise<void> {
  try {
    if (resourceType === "course") {
      if (grant) {
        await db.$executeRaw`
          UPDATE users
          SET enrolled_course_ids = (
            SELECT ARRAY(SELECT DISTINCT unnest(COALESCE(enrolled_course_ids, '{}') || ${[resourceId]}::text[]))
          )
          WHERE CAST(id AS text) = ${userId}
        `;
      } else {
        await db.$executeRaw`
          UPDATE users
          SET enrolled_course_ids = array_remove(COALESCE(enrolled_course_ids, '{}'), ${resourceId})
          WHERE CAST(id AS text) = ${userId}
        `;
      }
    }

    if (resourceType === "product") {
      if (grant) {
        await db.$executeRaw`
          UPDATE users
          SET purchased_product_ids = (
            SELECT ARRAY(SELECT DISTINCT unnest(COALESCE(purchased_product_ids, '{}') || ${[resourceId]}::text[]))
          )
          WHERE CAST(id AS text) = ${userId}
        `;
      } else {
        await db.$executeRaw`
          UPDATE users
          SET purchased_product_ids = array_remove(COALESCE(purchased_product_ids, '{}'), ${resourceId})
          WHERE CAST(id AS text) = ${userId}
        `;
      }
    }
  } catch (error) {
    // Le cache ne doit jamais empêcher l'octroi du droit lui-même.
    console.warn("[ENTITLEMENTS] Cache d'affichage non mis à jour:", (error as Error)?.message);
  }
}

