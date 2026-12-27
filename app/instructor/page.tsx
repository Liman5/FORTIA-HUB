import {redirect} from "next/navigation";
export default async function Page({searchParams}:{searchParams:Promise<{tab?:string}>}){
const {tab}=await searchParams;
if(tab==="earnings")redirect("/professional/wallet");
redirect("/professional?tab="+(tab&&["drafts","students","storage"].includes(tab)?tab:"courses"))
}