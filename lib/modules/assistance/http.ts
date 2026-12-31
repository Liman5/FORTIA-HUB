import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/services/authSession";
import { normalizeAdminRole } from "@/lib/server/adminRoles";
import { requireAdmin } from "@/lib/server/requireAdmin";
import { AppError, forbiddenError, unauthorizedError, withApiRoute, isAppError } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import type { AssistanceActor } from "./cases";

export const privateHeaders = {"Cache-Control":"private, no-store, max-age=0","Vary":"Cookie, Authorization","X-Content-Type-Options":"nosniff"};
export function privateRoute<C=unknown>(handler:(req:NextRequest,context:C)=>Promise<Response>){
  const wrapped=withApiRoute<C>(async(req,ctx)=>{
    try{return await handler(req,ctx);}
    catch(error){
      if(isAppError(error))throw error;
      // Avoid logging unexpected DB/storage messages that might include private proof or message text.
      throw new AppError(500,"ASSISTANCE_INTERNAL","Service d'assistance momentanément indisponible.",{expose:true});
    }
  });
  return async(req:NextRequest,context:C)=>{
    const response=await wrapped(req,context);
    for(const [key,value] of Object.entries(privateHeaders))response.headers.set(key,value);
    return response;
  };
}
export function json(data:unknown,status=200){
  return Response.json({success:true,data},{status,headers:privateHeaders});
}
export async function assistanceActor(req:NextRequest,write=false):Promise<AssistanceActor>{
  const staff=req.nextUrl.searchParams.get("staff")==="1";
  if(write){
    if(req.headers.get("sec-fetch-site")==="cross-site")throw forbiddenError("Origine non autorisée.");
    const origin=req.headers.get("origin");
    if(origin){
      try{if(new URL(origin).origin!==req.nextUrl.origin)throw forbiddenError("Origine non autorisée.")}
      catch{throw forbiddenError("Origine non autorisée.")}
    }
  }
  if(staff){
    const admin=await requireAdmin(req);
    if(!admin)throw unauthorizedError("Authentification administrative requise.");
    const role=normalizeAdminRole(admin.role);
    const canWrite=role==="superadmin"||role==="general";
    if(!canWrite&&role!=="superviseur")throw forbiddenError("Accès réservé au service clientèle.");
    if(write&&!canWrite)throw forbiddenError("Votre rôle est en lecture seule.");
    // An admin cannot participate in the staff capacity for their own customer case.
    const relatedMembers=await prisma.user.findMany({where:admin.via==="user_role"?{id:admin.id}:{email:{equals:admin.email,mode:"insensitive"}},select:{id:true,isActive:true,accountStatus:true},take:2});
    if(relatedMembers.length>1)throw forbiddenError("Identité administrative ambiguë.");
    const member=relatedMembers[0];
    if(admin.via==="user_role"&&(!member?.isActive||member.accountStatus!=="active"))throw forbiddenError("Compte non actif.");
    await enforceRateLimit(write?"adminSensitive":"assistanceRead",req,admin.id);
    return {type:"staff",id:admin.id,memberId:member?.id||"",write:canWrite};
  }
  const user=await getCurrentUser(req);
  if(!user)throw unauthorizedError();
  const member=await prisma.user.findUnique({where:{id:user.id},select:{isActive:true,accountStatus:true}});
  if(!member?.isActive||member.accountStatus!=="active")throw forbiddenError("Compte non actif.");
  await enforceRateLimit(write?"assistanceWrite":"assistanceRead",req,user.id);
  return {type:"member",id:user.id};
}
export async function bodyObject(req:NextRequest):Promise<Record<string,unknown>>{
  const length=Number(req.headers.get("content-length")||0);
  if(length>24_000)throw new AppError(413,"BODY_TOO_LARGE","Demande trop volumineuse.");
  const raw=await req.text();
  if(raw.length>24_000)throw new AppError(413,"BODY_TOO_LARGE","Demande trop volumineuse.");
  let value:unknown;
  try{value=JSON.parse(raw)}catch{throw new AppError(400,"INVALID_JSON","Demande invalide.")}
  if(!value||typeof value!=="object"||Array.isArray(value))throw new AppError(400,"INVALID_JSON","Demande invalide.");
  return value as Record<string,unknown>;
}
export function pageOf(req:NextRequest){
  const raw=req.nextUrl.searchParams.get("page")||"0";
  if(!/^\d{1,4}$/.test(raw)||Number(raw)>1000)throw new AppError(400,"INVALID_PAGINATION","Page invalide.");
  return Number(raw);
}
export type CaseParams={params:Promise<{id:string}>};
export type EvidenceParams={params:Promise<{id:string;entryId:string}>};
