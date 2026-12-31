import {NextResponse} from "next/server";
import {protectionCronAuthority,runProtectionCron} from "@/lib/server/protectionCron";
export const dynamic="force-dynamic";
export const maxDuration=300;
async function handle(req:Request){
 const status=protectionCronAuthority(req.headers);
 const headers={"Cache-Control":"no-store"};
 if(status!==200)return NextResponse.json({error:status===503?"Planificateur non configuré.":"Accès refusé."},{status,headers});
 try{return NextResponse.json({success:true,...await runProtectionCron()},{headers});}
 catch{console.warn("[PROTECTION] Cycle de planification interrompu.");return NextResponse.json({error:"Planification indisponible."},{status:503,headers});}
}
export const GET=handle;
export const POST=handle;

