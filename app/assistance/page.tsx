import { redirect } from "next/navigation";
import { assistanceMessagesHref } from "@/lib/shared/fortiaAssistance";

export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const raw=await searchParams;
  const params=new URLSearchParams();
  for(const key of ["c","case","enrollmentId","dispute","new"]){
    if(typeof raw[key]==="string")params.set(key,raw[key] as string);
  }
  redirect(assistanceMessagesHref(params));
}
