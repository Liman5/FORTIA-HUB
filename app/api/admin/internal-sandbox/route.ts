import {z} from "zod";
import {prisma} from "@/lib/prisma";
import {requireAdmin} from "@/lib/server/requireAdmin";
import {normalizeAdminRole} from "@/lib/shared/adminRoles";
import {enforceRateLimit} from "@/lib/server/rateLimits";
import {AppError,forbiddenError,unauthorizedError,withApiRoute} from "@/lib/server/errors";
import {INTERNAL_SANDBOX_KEY,internalSandboxConfigured,internalSandboxAllUsers,internalSandboxRuntimeEnabled} from "@/lib/modules/payments/internalSandbox";

export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
async function access(req:Parameters<typeof requireAdmin>[0]){
 const admin=await requireAdmin(req);
 if(!admin)throw unauthorizedError("Administration requise.");
 if(normalizeAdminRole(admin.role)!=="superadmin")throw forbiddenError("Réservé au superadministrateur.");
 return admin;
}
async function status(){
 const row=await prisma.platformConfig.findUnique({where:{key:INTERNAL_SANDBOX_KEY},select:{value:true}});
 const value=row?.value as {enabled?:boolean,updatedAt?:string}|null|undefined;
 return {success:true,configured:internalSandboxConfigured(),allUsers:internalSandboxAllUsers(),enabled:await internalSandboxRuntimeEnabled(),requested:value?.enabled===true,updatedAt:value?.updatedAt??null};
}
export const GET=withApiRoute(async req=>{
 await access(req);
 return Response.json(await status(),{headers});
});
export const PUT=withApiRoute(async req=>{
 const admin=await access(req);
 if(req.headers.get("x-fortia-internal")!=="sandbox-control")throw forbiddenError("Action non autorisée.");
 await enforceRateLimit("adminSensitive",req,admin.id);
 const parsed=z.object({enabled:z.boolean()}).strict().safeParse(await req.json().catch(()=>null));
 if(!parsed.success)throw new AppError(400,"INVALID_INPUT","Sélectionnez l’état du mode test.");
 if(parsed.data.enabled&&!internalSandboxConfigured())throw new AppError(409,"SANDBOX_NOT_CONFIGURED","Le circuit de test est interdit par la configuration serveur.");
 const value={enabled:parsed.data.enabled,updatedAt:new Date().toISOString(),updatedBy:admin.id};
 // SQL upsert locks the row against in-flight simulator operations holding FOR SHARE.
 // Never modify payment toggles, actual payment transactions, balances, or payouts here.
 await prisma.platformConfig.upsert({where:{key:INTERNAL_SANDBOX_KEY},create:{key:INTERNAL_SANDBOX_KEY,value},update:{value}});
 return Response.json(await status(),{headers});
});
