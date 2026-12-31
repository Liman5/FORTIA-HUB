import type { NextRequest } from "next/server";
import { privateRoute,assistanceActor,bodyObject,json,pageOf } from "@/lib/modules/assistance/http";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { createAssistanceCase,listAssistanceCases,coursePurchaseEligibility } from "@/lib/modules/assistance/cases";
export const dynamic="force-dynamic";
export const GET=privateRoute(async(req:NextRequest)=>{
  const actor=await assistanceActor(req);
  const courseId=req.nextUrl.searchParams.get("courseId");
  const results=await listAssistanceCases(actor,pageOf(req),req.nextUrl.searchParams.get("status")||"all",undefined,{search:req.nextUrl.searchParams.get("q"),enrollmentId:req.nextUrl.searchParams.get("enrollmentId"),courseId});
  const purchaseEligible=courseId&&req.nextUrl.searchParams.get("purchaseIssue")==="1"?await coursePurchaseEligibility(actor,courseId):undefined;
  return json({...results,...(purchaseEligible!==undefined?{purchaseEligible}:{})});
});
export const POST=privateRoute(async(req:NextRequest)=>{
  const actor=await assistanceActor(req,true);
  await enforceRateLimit("assistanceCase",req,actor.id);
  const result=await createAssistanceCase(actor,await bodyObject(req));
  return json(result,result.created?201:200);
});
