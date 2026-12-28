import type {NextRequest} from "next/server";
import { z } from "zod";
import {requirePlatformAdmin} from "@/lib/server/platformAdmin";
import {readLegalAdmin,saveLegalDraft,publishLegalDraft} from "@/lib/server/legal";
import {AppError,withApiRoute} from "@/lib/server/errors";
import {enforceRateLimit} from "@/lib/server/rateLimits";
import {LEGAL_MAX_LENGTH} from "@/lib/data/legal";
export const dynamic="force-dynamic";
const revision=z.string().max(100);
const bodySchema=z.discriminatedUnion("action",[
  z.object({action:z.literal("save"),revision,terms:z.string().min(1).max(LEGAL_MAX_LENGTH),privacy:z.string().min(1).max(LEGAL_MAX_LENGTH)}).strict(),
  z.object({action:z.literal("publish"),revision,internalTest:z.boolean(),confirmed:z.literal(true)}).strict(),
]);
const get=withApiRoute(async (request:NextRequest)=>{
  const guard=await requirePlatformAdmin(request);
  if(guard.error) return guard.error;
  return Response.json(await readLegalAdmin());
});
const put=withApiRoute(async (request:NextRequest)=>{
  const guard=await requirePlatformAdmin(request);
  if(guard.error) return guard.error;
  if(request.headers.get("sec-fetch-site")==="cross-site"||request.headers.get("x-fortia")!=="legal") throw new AppError(403,"FORBIDDEN","Origine refusée.");
  await enforceRateLimit("adminSensitive",request,guard.admin.id);
  const raw=await request.text();
  if(raw.length>LEGAL_MAX_LENGTH*12+1000) throw new AppError(413,"LEGAL_TOO_LONG","Document trop volumineux.");
  let input: unknown;
  try{input=JSON.parse(raw);}catch{throw new AppError(400,"INVALID_JSON","Données invalides.");}
  const parsed=bodySchema.safeParse(input);
  if(!parsed.success)throw new AppError(400,"VALIDATION_ERROR","Vérifiez les champs et la confirmation.");
  const value=parsed.data;
  if(value.action==="save")await saveLegalDraft(value);else await publishLegalDraft(value);
  return Response.json(await readLegalAdmin());
});
async function privateResponse(handler:typeof get,request:NextRequest){
  const response=await handler(request,undefined);
  response.headers.set("Cache-Control","private, no-store");
  return response;
}
export async function GET(request:NextRequest){return privateResponse(get,request);}
export async function PUT(request:NextRequest){return privateResponse(put,request);}
