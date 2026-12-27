import {redirect} from "next/navigation";
export default async function Page({searchParams}:{searchParams:Promise<{tab?:string}>}){
const {tab}=await searchParams;
redirect("/professional?tab="+(tab==="orders"?"sales":tab==="settings"?"settings":"products"))
}