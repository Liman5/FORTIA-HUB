// One professional identity dossier per authenticated account; existing database enum
// "freelance" denotes a natural person and does not grant a freelance role.
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { WriteError } from "@/lib/server/writeAuthorization";
import { verifyKycUnlockToken } from "@/lib/server/kycLock";
import { allowsPrivateAttachment } from "@/lib/data/privateAttachmentPolicy";

export type KycWriteData = Record<string, any>;
export type KycKind = "freelance" | "enterprise";

const clean = (value: unknown, max=200) => typeof value === "string" ? value.trim().slice(0,max) : "";
export function sanitizeKycFileUrl(value: unknown): string {
  const raw=clean(value,2000);
  return raw.startsWith("data:") ? "" : raw;
}

export interface KycApplicant { id?: string | null; email?: string | null; }

export function validateKycSubmission(data: KycWriteData, applicantId: string) {
  const type=data.applicantType;
  if(type!=="freelance"&&type!=="enterprise")throw new WriteError(400,"Choisissez particulier ou entreprise.");
  const required=["firstName","lastName","phone","country","address","documentType","documentNumber","idExpirationDate"];
  if(required.some(key=>!clean(data[key])))throw new WriteError(400,"Complétez les informations obligatoires.");
  if(clean(data.firstName).length<2||clean(data.lastName).length<2||clean(data.address).length<5||clean(data.documentNumber).length<5||
    !/^\+?[0-9]{8,15}$/.test(clean(data.phone).replace(/\s+/g,"")))throw new WriteError(400,"Vérifiez votre identité, adresse et téléphone.");
  const date=clean(data.idExpirationDate);
  const timestamp=Date.parse(date+"T00:00:00Z");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==date||date<=new Date().toISOString().slice(0,10))throw new WriteError(400,"La pièce d’identité doit être en cours de validité.");
  const fields=["idRectoUrl","idVersoUrl","selfieUrl"];
  if(type==="enterprise"){
    if(!clean(data.repRole)||clean(data.companyName).length<2||!clean(data.legalForm)||clean(data.rccmNumber).length<4)throw new WriteError(400,"Complétez les renseignements de votre entreprise.");
    fields.push("companyDocUrl");
  }
  const files=fields.map(key=>sanitizeKycFileUrl(data[key]));
  if(new Set(files).size!==files.length||files.some(url=>!url||url==="#"||!allowsPrivateAttachment(url,"kyc-documents",applicantId)))throw new WriteError(400,"Importez vos propres pièces distinctes et obligatoires.");
  return type as KycKind;
}

type Tx=Prisma.TransactionClient;
async function lockAccount(tx:Tx,id:string){
  await tx.$queryRaw`SELECT id FROM users WHERE id::text=${id} FOR UPDATE`;
  const account=await tx.user.findUnique({where:{id},select:{id:true,email:true,accountType:true,kycStatus:true,isActive:true,accountStatus:true}});
  if(!account?.isActive||account.accountStatus!=="active")throw new WriteError(403,"Compte indisponible.");
  return account;
}

export async function submitKycSubmission(applicant:KycApplicant,data:KycWriteData):Promise<string> {
  if(!applicant.id)throw new WriteError(401,"Connexion requise.");
  const id=applicant.id;
  const type=validateKycSubmission(data,id);
  return prisma.$transaction(async tx=>{
    const account=await lockAccount(tx,id);
    if(account.accountType==="enterprise"&&type!=="enterprise")throw new WriteError(400,"Votre compte entreprise nécessite des justificatifs d’entreprise.");
    const matching=await tx.kycSubmission.findMany({where:{applicantId:id,status:{in:["En_attente","Approuve"]}},select:{status:true,applicantType:true},orderBy:{submittedAt:"desc"}});
    if(matching.some(d=>d.status==="En_attente"))throw new WriteError(409,"Un dossier est déjà en cours de vérification.");
    if(account.kycStatus==="approuve"&&matching.some(d=>d.status==="Approuve"&&(account.accountType!=="enterprise"||d.applicantType==="enterprise")))throw new WriteError(409,"Votre identité professionnelle est déjà vérifiée.");
    const enterprise=type==="enterprise";
    const firstName=clean(data.firstName,80),lastName=clean(data.lastName,80),companyName=enterprise?clean(data.companyName):"";
    const applicantName=enterprise?companyName+" ("+firstName+" "+lastName+")":firstName+" "+lastName;
    const created=await tx.kycSubmission.create({data:{
      applicantType:type,applicantId:id,applicantName,firstName,lastName,repRole:enterprise?clean(data.repRole):"Particulier",
      email:account.email,phone:clean(data.phone),country:clean(data.country),address:clean(data.address,500),
      documentType:clean(data.documentType),documentNumber:clean(data.documentNumber),idExpirationDate:clean(data.idExpirationDate),
      idRectoUrl:sanitizeKycFileUrl(data.idRectoUrl),idVersoUrl:sanitizeKycFileUrl(data.idVersoUrl),selfieUrl:sanitizeKycFileUrl(data.selfieUrl),
      companyName,legalForm:enterprise?clean(data.legalForm):"",rccmNumber:enterprise?clean(data.rccmNumber):"",
      companyDocUrl:enterprise?sanitizeKycFileUrl(data.companyDocUrl):"",documentFileUrl:"",
      status:"En_attente",
    }});
    await tx.user.update({where:{id},data:{kycStatus:"en_attente",badge:"none",badgeLabel:""}});
    return created.id;
  });
}

export async function approveKycSubmissionById(kycId:string,adminNotes?:unknown,unlockToken?:unknown):Promise<{id:string;userId:string;applicantType:KycKind}> {
  // No email or caller-controlled identity fallback: historical unbound dossiers require manual reconciliation.
  const initial=await prisma.kycSubmission.findUnique({where:{id:kycId},select:{applicantId:true}});
  if(!initial)throw new WriteError(404,"Dossier introuvable.");
  if(!initial.applicantId)throw new WriteError(409,"Dossier historique non rattaché : contactez l’administration pour rapprocher son identité.");
  const userId=initial.applicantId;
  return prisma.$transaction(async tx=>{
    const account=await lockAccount(tx,userId);
    const sub=await tx.kycSubmission.findUnique({where:{id:kycId}});
    if(!sub||sub.applicantId!==userId||sub.status!=="En_attente")throw new WriteError(409,"Ce dossier a déjà été traité.");
    if(sub.lockCodeHash&&!await verifyKycUnlockToken(kycId,unlockToken))throw new WriteError(403,"Déverrouillez le dossier avant de l’approuver.");
    const latest=await tx.kycSubmission.findFirst({where:{applicantId:userId,status:"En_attente"},orderBy:[{submittedAt:"desc"},{id:"desc"}],select:{id:true}});
    if(latest?.id!==kycId)throw new WriteError(409,"Examinez le dossier le plus récent.");
    if(account.accountType==="enterprise"&&sub.applicantType!=="enterprise")throw new WriteError(409,"Justificatifs d’entreprise requis.");
    validateKycSubmission(sub,userId);
    const result=await tx.kycSubmission.updateMany({where:{id:kycId,applicantId:userId,status:"En_attente"},data:{status:"Approuve",adminNotes:clean(adminNotes,1000)||sub.adminNotes}});
    if(result.count!==1)throw new WriteError(409,"Ce dossier a déjà été traité.");
    const enterprise=sub.applicantType==="enterprise";
    await tx.user.update({where:{id:userId},data:{
      kycStatus:"approuve",badge:enterprise?"gold":"green",
      badgeLabel:enterprise?"Badge Doré (Entreprise vérifiée)":"Badge Vert (Identité vérifiée)",
    }});
    // KYC does not create or publish a shop, centre or service profile and grants no financial privileges.
    return {id:kycId,userId,applicantType:sub.applicantType};
  });
}

/** Refusal is a recorded decision, never an automatic client-side validation error. */
export async function rejectKycSubmissionById(kycId:string,reason:unknown,unlockToken?:unknown):Promise<{id:string;userId:string}>{
  const message=clean(reason,1000);
  if(message.length<5)throw new WriteError(400,"Indiquez le motif du refus (5 caractères minimum).");
  const initial=await prisma.kycSubmission.findUnique({where:{id:kycId},select:{applicantId:true}});
  if(!initial?.applicantId)throw new WriteError(409,"Dossier introuvable ou non rattaché à un compte.");
  const userId=initial.applicantId;
  return prisma.$transaction(async tx=>{
    await lockAccount(tx,userId);
    const dossier=await tx.kycSubmission.findUnique({where:{id:kycId}});
    if(!dossier||dossier.applicantId!==userId||dossier.status!=="En_attente")throw new WriteError(409,"Ce dossier a déjà été traité.");
    if(dossier.lockCodeHash&&!await verifyKycUnlockToken(kycId,unlockToken))throw new WriteError(403,"Déverrouillez le dossier avant de le traiter.");
    const result=await tx.kycSubmission.updateMany({where:{id:kycId,applicantId:userId,status:"En_attente"},data:{status:"Rejete",rejectionReason:message,adminNotes:message}});
    if(result.count!==1)throw new WriteError(409,"Ce dossier a déjà été traité.");
    // Do not revoke an independently approved historical identity when refusing a duplicate request.
    const owner=await tx.user.findUnique({where:{id:userId},select:{kycStatus:true}});
    if(owner?.kycStatus!=="approuve")await tx.user.update({where:{id:userId},data:{kycStatus:"rejete",badge:"none",badgeLabel:""}});
    return {id:kycId,userId};
  });
}
