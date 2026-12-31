import {createHash} from "node:crypto";
import type { NextRequest } from "next/server";
import { AppError } from "@/lib/server/errors";
import { privateRoute,assistanceActor,privateHeaders,type EvidenceParams } from "@/lib/modules/assistance/http";
import { getAssistanceAttachment } from "@/lib/modules/assistance/cases";
import { getBucketNames,readBoundedPrivateObject } from "@/lib/services/r2Storage";
import { MAX_ASSISTANCE_ATTACHMENT } from "@/lib/shared/fortiaAssistance";
export const dynamic="force-dynamic";
export const GET=privateRoute<EvidenceParams>(async(req:NextRequest,{params})=>{
  const actor=await assistanceActor(req);
  const {id,entryId}=await params;
  const evidence=await getAssistanceAttachment(actor,id,entryId);
  const buckets=getBucketNames();
  if(!buckets.privateBucket||buckets.privateBucket===buckets.publicBucket)throw new AppError(503,"PRIVATE_STORAGE_UNAVAILABLE","Stockage privé indisponible.");
  const bytes=await readBoundedPrivateObject(evidence.key,MAX_ASSISTANCE_ATTACHMENT,req.signal);
  if(!bytes||bytes.length!==evidence.size||createHash("sha256").update(bytes).digest("hex")!==evidence.sha256)
    throw new AppError(409,"EVIDENCE_INTEGRITY","Le justificatif est indisponible ou a été altéré.");
  // No public or reusable storage URLs. PDF/image bytes are downloaded, never rendered inline.
  const filename=evidence.name.replace(/[^a-zA-Z0-9._-]/g,"_").slice(-150)||"justificatif";
  return new Response(new Uint8Array(bytes),{headers:{...privateHeaders,
    "Content-Type":"application/octet-stream","Content-Disposition":'attachment; filename="'+filename+'"',
    "Content-Length":String(bytes.length),"Content-Security-Policy":"default-src 'none'; sandbox"}});
});
