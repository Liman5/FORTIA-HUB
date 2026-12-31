// Server-only private pilot authorization; explicit all-users opt-in or a
// valid UUID allowlist. A real-money environment always fails CLOSED.
import "server-only";
import type {Prisma} from "@prisma/client";
import {prisma} from "@/lib/prisma";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const INTERNAL_SANDBOX_KEY="payments:internalSandbox";
function pilotUsers():Set<string>|null{
 const ids=String(process.env.FORTIA_PROTECTION_TEST_USER_IDS||"").split(",").map(id=>id.trim());
 if(!ids.length||ids.some(id=>!UUID.test(id)))return null;
 return new Set(ids.map(id=>id.toLowerCase()));
}
export function internalSandboxEnabled():boolean{
 return process.env.FORTIA_PROTECTION_PREPROD_ENABLED==="true"
   &&process.env.PAYMENTS_SANDBOX_ENABLED==="true"
   &&process.env.PAYMENTS_LIVE_ENABLED!=="true"
   &&(process.env.FORTIA_PROTECTION_TEST_ALL_USERS==="true"||Boolean(pilotUsers()?.size));
}
export const internalSandboxConfigured=internalSandboxEnabled;
export const internalSandboxAllUsers=()=>internalSandboxEnabled()&&process.env.FORTIA_PROTECTION_TEST_ALL_USERS==="true";
export const internalSandboxUserIds=():string[]=>internalSandboxEnabled()?Array.from(pilotUsers()||[]):[];
export function internalSandboxAllowed(userId:string|null|undefined):boolean{
 return !!userId&&UUID.test(userId)&&internalSandboxEnabled()&&(internalSandboxAllUsers()||!!pilotUsers()?.has(userId.toLowerCase()));
}
/** A missing or malformed production control record fails closed. Shared
 * row locks on monetary transactions serialize against administrative disable. */
export async function internalSandboxRuntimeEnabled(db:Prisma.TransactionClient=prisma,lock=false):Promise<boolean>{
 if(!internalSandboxEnabled())return false;
 try{
  const row=lock?(await db.$queryRaw<{value:unknown}[]>`SELECT value FROM platform_config WHERE key=${INTERNAL_SANDBOX_KEY} FOR SHARE`)[0]
    :await db.platformConfig.findUnique({where:{key:INTERNAL_SANDBOX_KEY},select:{value:true}});
  return row?(row.value as {enabled?:unknown}|null)?.enabled===true:process.env.NODE_ENV!=="production";
 }catch{return false;}
}
export async function internalSandboxRuntimeAllowed(userId:string|null|undefined,db:Prisma.TransactionClient=prisma,lock=false):Promise<boolean>{
 return internalSandboxAllowed(userId)&&await internalSandboxRuntimeEnabled(db,lock);
}
