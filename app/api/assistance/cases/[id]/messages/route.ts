import {createHash,randomUUID} from "node:crypto";
import type { NextRequest } from "next/server";
import { AppError } from "@/lib/server/errors";
import { privateRoute,assistanceActor,bodyObject,json,type CaseParams } from "@/lib/modules/assistance/http";
import { assertAssistanceCanSend,sendAssistanceEntry,type PrivateAttachment } from "@/lib/modules/assistance/cases";
import { isAssistanceId,isAssistanceMime,MAX_ASSISTANCE_ATTACHMENT } from "@/lib/shared/fortiaAssistance";
import { checkDeclaredType } from "@/lib/server/fileSignatures";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { deleteFromR2,isPrivateBucketConfigured,getBucketNames,uploadToR2 } from "@/lib/services/r2Storage";
import { markStorageObjectDeleted,recordStorageObject } from "@/lib/server/storageInventory";
export const dynamic="force-dynamic";
export const POST=privateRoute<CaseParams>(async(req:NextRequest,{params})=>{
  const actor=await assistanceActor(req,true);
  const {id}=await params;
  if(!isAssistanceId(id))throw new AppError(400,"INVALID_ID","Dossier invalide.");
  const caseId=id.toLowerCase();
  let attachment:PrivateAttachment|null=null;
  let input:Record<string,unknown>;
  if((req.headers.get("content-type")||"").toLowerCase().startsWith("multipart/form-data")){
    // Prove authorization before reading multipart data or uploading bytes.
    await assertAssistanceCanSend(actor,caseId);
    await enforceRateLimit("assistanceAttachment",req,actor.id);
    const length=Number(req.headers.get("content-length")||0);
    if(length>MAX_ASSISTANCE_ATTACHMENT+32_000)throw new AppError(413,"FILE_TOO_LARGE","Justificatif : maximum 2 Mo.");
    let form:FormData;
    try{form=await req.formData()}catch{throw new AppError(400,"INVALID_FORM","Justificatif invalide.")}
    const file=form.get("file");
    if(!(file instanceof File)||!isAssistanceMime(file.type)||file.size<1||file.size>MAX_ASSISTANCE_ATTACHMENT)
      throw new AppError(400,"INVALID_FILE","Format JPEG, PNG, WebP ou PDF, maximum 2 Mo.");
    const body=form.get("body");
    const requestId=form.get("requestId");
    const shared=form.get("shared");
    if(typeof body!=="string"||body.length>4000||body.includes("\u0000")||!isAssistanceId(requestId)||
       (shared!=="true"&&shared!=="false"))throw new AppError(400,"INVALID_FORM","Message invalide.");
    input={requestId,body,kind:"evidence",shared:shared==="true"};
    const bytes=Buffer.from(await file.arrayBuffer());
    const signatureError=checkDeclaredType(file.type,bytes);
    if(signatureError)throw new AppError(400,"INVALID_FILE",signatureError);
    const buckets = getBucketNames();
    if(!isPrivateBucketConfigured()||buckets.privateBucket===buckets.publicBucket)throw new AppError(503,"PRIVATE_STORAGE_UNAVAILABLE","Le stockage privé est momentanément indisponible. Vous pouvez envoyer un justificatif texte.");
    const ext={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","application/pdf":"pdf"}[file.type];
    const safeStem=file.name.replace(/[^a-zA-Z0-9._-]/g,"_").replace(/\.[^.]+$/,"").slice(-140)||"justificatif";
    const name=safeStem+"."+ext;
    // New random key on every attempt: no user-selected storage key, no replacement of an existing proof.
    const stored=await uploadToR2("support-evidence",caseId,randomUUID()+"."+ext,bytes,file.type,false);
    attachment={key:stored.key,name,mime:file.type,size:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")};
    await recordStorageObject({key:stored.key,folder:"support-evidence",entityId:caseId,size:bytes.length,contentType:file.type});
  } else input=await bodyObject(req);
  // Revalidate the participant and dispute / invitation under the row lock before writing.
  const result=await sendAssistanceEntry(actor,caseId,input,attachment);
  if(attachment&&!result.created){
    // A duplicate request must not retain the NEW unreferenced object. Never delete on an ambiguous commit failure.
    try{await deleteFromR2(attachment.key);await markStorageObjectDeleted(attachment.key)}catch{/* inventory retains the orphan for review */}
  }
  return json(result,result.created?201:200);
});
