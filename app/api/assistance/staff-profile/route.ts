import type {NextRequest} from "next/server";
import {privateRoute,assistanceActor,bodyObject,json} from "@/lib/modules/assistance/http";
import {getAssistanceStaffProfile,setAssistanceStaffProfile} from "@/lib/modules/assistance/cases";
export const dynamic="force-dynamic";
export const GET=privateRoute(async(req:NextRequest)=>{
  const actor=await assistanceActor(req);
  return json(await getAssistanceStaffProfile(actor));
});
export const POST=privateRoute(async(req:NextRequest)=>{
  const actor=await assistanceActor(req,true);
  return json(await setAssistanceStaffProfile(actor,await bodyObject(req)));
});
