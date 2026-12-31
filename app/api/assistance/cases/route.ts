import type { NextRequest } from "next/server";
import { privateRoute,assistanceActor,bodyObject,json,pageOf } from "@/lib/modules/assistance/http";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { createAssistanceCase,listAssistanceCases } from "@/lib/modules/assistance/cases";
export const dynamic="force-dynamic";
export const GET=privateRoute(async(req:NextRequest)=>{
  const actor=await assistanceActor(req);
  return json(await listAssistanceCases(actor,pageOf(req),req.nextUrl.searchParams.get("status")||"all"));
});
export const POST=privateRoute(async(req:NextRequest)=>{
  const actor=await assistanceActor(req,true);
  await enforceRateLimit("assistanceCase",req,actor.id);
  const result=await createAssistanceCase(actor,await bodyObject(req));
  return json(result,result.created?201:200);
});
