import type { NextRequest } from "next/server";
import { privateRoute,assistanceActor,json,type CaseParams } from "@/lib/modules/assistance/http";
import { inviteAssistanceInstructor } from "@/lib/modules/assistance/cases";
export const dynamic="force-dynamic";
export const POST=privateRoute<CaseParams>(async(req:NextRequest,{params})=>{
  const actor=await assistanceActor(req,true);
  return json(await inviteAssistanceInstructor(actor,(await params).id));
});
