import type { NextRequest } from "next/server";
import { privateRoute,assistanceActor,json,pageOf,type CaseParams } from "@/lib/modules/assistance/http";
import { getAssistanceCase } from "@/lib/modules/assistance/cases";
export const dynamic="force-dynamic";
export const GET=privateRoute<CaseParams>(async(req:NextRequest,{params})=>{
  const actor=await assistanceActor(req);
  return json(await getAssistanceCase(actor,(await params).id,pageOf(req)));
});
