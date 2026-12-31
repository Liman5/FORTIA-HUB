// ============================================================
// FORTIA HUB — Contrôle d'accès aux fichiers Cloudflare R2
// Une clé ne suffit jamais à prouver l'accès à un contenu privé.
// ============================================================
import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/services/authSession";
import { requireAdmin } from "@/lib/server/requireAdmin";
import { hasEntitlement } from "@/lib/modules/payments/entitlements";
import { ownsCanonicalIdentity } from "@/lib/server/ownership";
import { canWriteDomain } from "@/lib/server/adminRoles";
import { KYC_DOC_SLOTS, isGroupHidden, verifyKycUnlockToken } from "@/lib/server/kycLock";
import { r2KeyFromValue, isSafeEntityId, isOwnedTemporaryEntity } from "@/lib/data/storageKeyPolicy";
import { lessonMediaMatchesCourse } from "@/lib/data/lessonMediaStatus";
import { assertCourseAccess } from "@/lib/modules/academy/progress";

export const PUBLIC_FOLDERS = ["store-images", "blog-images", "site-media", "product-images"] as const;
export const PRIVATE_FOLDERS = ["kyc-documents", "product-files", "course-media", "certificates"] as const;
export type StorageFolder = (typeof PUBLIC_FOLDERS)[number] | (typeof PRIVATE_FOLDERS)[number];
export interface StorageActor {
  userId: string;
  email: string;
  name: string;
  accountType: string;
  enrolledCourseIds: string[];
  purchasedProductIds: string[];
  isAdmin: boolean;
  adminRole?: string;
  adminId?: string;
}
export interface ParsedKey {
  folder: string;
  entityId: string;
  fileName: string;
  isPublic: boolean;
}
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: string) => UUID_PATTERN.test(v);
const keyFor = (p: ParsedKey) => p.folder + "/" + p.entityId + "/" + p.fileName;
export function parseStorageKey(key: string): ParsedKey | null {
  if (r2KeyFromValue(key) !== key || key.includes("..") || key.startsWith("/")) return null;
  const [folder, entityId, ...fileParts] = key.split("/");
  if (!isSafeEntityId(entityId) || !fileParts.length) return null;
  return { folder, entityId, fileName: fileParts.join("/"), isPublic: (PUBLIC_FOLDERS as readonly string[]).includes(folder) };
}
export function canReadWithoutSession(key: string): boolean { return !!parseStorageKey(key)?.isPublic; }
const matchesKey = (ref: unknown, key: string) => r2KeyFromValue(ref) === key;
const textFilter = (key: string) => ({ contains: key });
function productOwner(p: { vendorId: string | null; store: {vendorId:string|null;ownerEmail:string} | null }, actor: StorageActor) {
  if (p.vendorId) return p.vendorId === actor.userId;
  return !!p.store && ownsCanonicalIdentity(p.store.vendorId,p.store.ownerEmail,actor.userId,actor.email);
}
function canReviewContent(actor: StorageActor) { return actor.isAdmin && !!actor.adminRole && canWriteDomain(actor.adminRole,"content"); }
function canReviewKyc(actor: StorageActor) { return actor.isAdmin && !!actor.adminRole && canWriteDomain(actor.adminRole,"kyc"); }
async function linkedProduct(key: string, parsed: ParsedKey) {
  if (parsed.folder !== "product-files") return null;
  const rows = await prisma.product.findMany({
    where: {
      ...(isUuid(parsed.entityId) ? { id: parsed.entityId } : {}),
      OR: [{downloadUrl: textFilter(key)}, {files:{some:{fileUrl:textFilter(key)}}}],
    },
    select: { id: true, vendorId: true, price: true, isPublished: true, isApproved: true, moderationStatus: true, downloadUrl:true,
      store:{select:{vendorId:true,ownerEmail:true,status:true,isOpen:true}}, files:{select:{fileUrl:true}} },
    take: 25,
  });
  const exact = rows.filter(p=>matchesKey(p.downloadUrl,key)||p.files.some(f=>matchesKey(f.fileUrl,key)));
  // Shared temporary namespaces are accepted only when a unique, exact attachment exists.
  if(exact.length!==1) return null;
  return exact[0];
}
function isPublicFree(p: NonNullable<Awaited<ReturnType<typeof linkedProduct>>>) {
  return Number(p.price)===0 && p.isPublished && p.isApproved && p.moderationStatus==="ok" && (!p.store || (p.store.status==="active" && p.store.isOpen));
}
export async function isFreePublicDeliverable(key:string, parsed:ParsedKey):Promise<boolean>{
  const p=await linkedProduct(key,parsed);
  return !!p && isPublicFree(p);
}
export async function getStorageActor(req: NextRequest): Promise<StorageActor | null> {
  const [user,admin] = await Promise.all([getCurrentUser(req),requireAdmin(req)]);
  if(!user&&!admin)return null;
  return {userId:user?.id||"", email:user?.email||admin?.email||"",name:user?.name||admin?.name||"", accountType:user?.accountType||(admin?"admin":""), enrolledCourseIds:user?.enrolledCourseIds||[],purchasedProductIds:user?.purchasedProductIds||[],isAdmin:!!admin,adminRole:admin?.role,adminId:admin?.id};
}

/** Temporary uploads are namespaced by the authenticated account, not the submitted id. */
export function scopeUploadEntity(actor: StorageActor, folder:string, supplied:string):string {
  if(!isSafeEntityId(supplied))return "";
  if(actor.isAdmin||isUuid(supplied)||isOwnedTemporaryEntity(supplied,actor.userId))return supplied;
  if(!actor.userId||!isSafeEntityId(actor.userId))return "";
  if(!["product-files","product-images","store-images","kyc-documents"].includes(folder))return supplied;
  const prefix=folder==="kyc-documents"?"kyc":folder==="store-images"?"store":"new";
  if(!/^(?:new|kyc|store|draft|product|center)-[a-zA-Z0-9_-]+$/.test(supplied))return "";
  return prefix+"-"+actor.userId+"-"+randomUUID();
}

async function linkedKyc(key:string, parsed:ParsedKey){
  const rows=await prisma.kycSubmission.findMany({
    where:{...(isUuid(parsed.entityId)?{id:parsed.entityId}:{}),OR:KYC_DOC_SLOTS.map(slot=>({[slot]:textFilter(key)})) as Prisma.KycSubmissionWhereInput[]},
    select:{id:true,applicantId:true,hiddenFields:true,idRectoUrl:true,idVersoUrl:true,selfieUrl:true,companyDocUrl:true,documentFileUrl:true},take:25,
  });
  const exact=rows.filter(row=>KYC_DOC_SLOTS.some(slot=>matchesKey(row[slot],key)));
  return exact.length===1?exact[0]:null;
}
export async function canReadPrivateKey(actor:StorageActor,parsed:ParsedKey,kycUnlockToken?:unknown):Promise<boolean>{
  const key=keyFor(parsed);
  switch(parsed.folder){
    case "kyc-documents":{
      const sub=await linkedKyc(key,parsed);
      if(!sub) return false;
      if(!!actor.userId&&sub.applicantId===actor.userId)return true;
      if(!canReviewKyc(actor))return false;
      return !isGroupHidden(sub.hiddenFields,"files") || await verifyKycUnlockToken(sub.id,kycUnlockToken);
    }
    case "product-files":{
      const p=await linkedProduct(key,parsed);
      if(!p)return false;
      if(canReviewContent(actor)||productOwner(p,actor))return true;
      if(p.moderationStatus!=="ok")return false;
      return isPublicFree(p)||await hasEntitlement(actor.userId,"product",p.id);
    }
    case "course-media":{
      const rows=await prisma.courseLesson.findMany({
        where:{ videoUrl:textFilter(key) },take:25,
        select:{videoUrl:true,chapter:{select:{course:{select:{id:true,title:true,categoryLabel:true,price:true,isPublished:true,instructorId:true,centerId:true,moderationStatus:true,center:{select:{ownerId:true}}}}}}},
      });
      const exact=rows.filter(row=>matchesKey(row.videoUrl,key)&&lessonMediaMatchesCourse(parsed.entityId,{courseId:row.chapter.course.id,centerId:row.chapter.course.centerId,instructorId:row.chapter.course.instructorId,centerOwnerId:row.chapter.course.center?.ownerId}));
      // An old shared center namespace isn't a blanket grant to the center's assets.
      const unique=[...new Map(exact.map(r=>[r.chapter.course.id,r.chapter.course])).values()];
      if(unique.length!==1)return false;
      const course=unique[0];
      if(canReviewContent(actor)||course.instructorId===actor.userId)return true;
      if(!actor.userId||course.moderationStatus!=="ok")return false;
      try{const access=await assertCourseAccess(actor.userId,course.id,course);return !access.hybridEnrollmentId&&!access.pilotPaymentId}catch{return false}
    }
    case "certificates":{
      if(!isUuid(parsed.entityId))return false;
      const cert=await prisma.certificate.findUnique({where:{id:parsed.entityId},select:{userId:true}});
      return !!cert&&(canReviewContent(actor)||(!!actor.userId&&cert.userId===actor.userId));
    }
    default:return false;
  }
}

export async function canWriteKey(actor:StorageActor,parsed:ParsedKey):Promise<boolean>{
  if(actor.isAdmin) return !!actor.adminRole&&canWriteDomain(actor.adminRole,parsed.folder==="kyc-documents"?"kyc":"content");
  if(!actor.userId)return false;
  const {entityId,folder}=parsed;
  if(["product-files","product-images","store-images","kyc-documents"].includes(folder)&&isOwnedTemporaryEntity(entityId,actor.userId))return true;
  if(!isUuid(entityId))return false;
  switch(folder){
    case "store-images":{
      const store=await prisma.store.findUnique({where:{id:entityId},select:{vendorId:true,ownerEmail:true}});
      if(store)return ownsCanonicalIdentity(store.vendorId,store.ownerEmail,actor.userId,actor.email);
      const center=await prisma.trainingCenter.findUnique({where:{id:entityId},select:{ownerId:true}});
      return center?.ownerId===actor.userId;
    }
    case "product-images":
    case "product-files":{
      const p=await prisma.product.findUnique({where:{id:entityId},select:{vendorId:true,store:{select:{vendorId:true,ownerEmail:true}}}});
      return !!p&&productOwner(p,actor);
    }
    case "course-media":{
      const course=await prisma.course.findUnique({where:{id:entityId},select:{instructorId:true,centerId:true}});
      if(!course)return false;
      if(course.instructorId)return course.instructorId===actor.userId;
      if(!course.centerId)return false;
      const center=await prisma.trainingCenter.findUnique({where:{id:course.centerId},select:{ownerId:true}});
      return center?.ownerId===actor.userId;
    }
    case "kyc-documents":{
      const sub=await prisma.kycSubmission.findUnique({where:{id:entityId},select:{applicantId:true}});
      return sub?.applicantId===actor.userId;
    }
    default:return false;
  }
}
