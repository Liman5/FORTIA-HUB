import type { NextRequest } from "next/server";
import { privateRoute,assistanceActor,bodyObject,json,type CaseParams } from "@/lib/modules/assistance/http";
import { closeAssistanceCase } from "@/lib/modules/assistance/cases";
export const dynamic="force-dynamic";
export const POST=privateRoute<CaseParams>(async(req:NextRequest,{params})=>{
  const actor=await assistanceActor(req,true);
  return json(await closeAssistanceCase(actor,(await params).id,await bodyObject(req)));
});
