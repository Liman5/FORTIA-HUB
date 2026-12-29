import "server-only";
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { WriteError } from "@/lib/server/writeAuthorization";
import { sendEmail } from "@/lib/server/email";

export const withdrawalOtpPrefix = "private:withdrawal-otp:";
const ttl = 10 * 60_000;
const cooldown = 60_000;
const keyFor = (userId: string) => withdrawalOtpPrefix + userId;
interface Challenge { id:string; binding:string; digest:string; sentAt:number; expiresAt:number; attempts:number; state:"sending"|"ready"|"failed"|"consumed" }

function hash(parts: unknown[]): string {
  const secret=process.env.JWT_SECRET;
  if(!secret || secret.length<32)throw new WriteError(503,"Confirmation par e-mail indisponible.");
  return createHmac("sha256",secret).update(JSON.stringify(["fortia-withdrawal-otp-v1",...parts])).digest("hex");
}
export function withdrawalBinding(userId:string,email:string,storeId:string,amountMinor:number,revision:string,provider:string,accountDetails:string) {
  return hash([userId,email,storeId,amountMinor,revision,provider,accountDetails]);
}
function digest(id:string,binding:string,code:string){return hash([id,binding,code]);}
function equals(a:string,b:string){return /^[a-f0-9]{64}$/.test(a)&&/^[a-f0-9]{64}$/.test(b)&&timingSafeEqual(Buffer.from(a,"hex"),Buffer.from(b,"hex"));}
function record(value:unknown):Challenge|null {
  if(!value||typeof value!=="object")return null;
  const c=value as Challenge;
  return typeof c.id==="string"&&typeof c.binding==="string"&&typeof c.digest==="string"&&Number.isFinite(c.sentAt)&&Number.isFinite(c.expiresAt)&&Number.isInteger(c.attempts)&&["sending","ready","failed","consumed"].includes(c.state)?c:null;
}
export async function lockWithdrawalAccount(tx:Prisma.TransactionClient,userId:string) {
  await tx.$queryRaw`SELECT id FROM users WHERE CAST(id AS text)=${userId} FOR UPDATE`;
}
export async function prepareWithdrawalOtp(tx:Prisma.TransactionClient,userId:string,binding:string) {
  const key=keyFor(userId);
  const existing=await tx.platformConfig.findUnique({where:{key}});
  const previous=record(existing?.value);
  const now=Date.now();
  if(previous&&now-previous.sentAt<cooldown)throw new WriteError(429,"Attendez une minute avant de demander un nouveau code.");
  const code=String(randomInt(0,1000000)).padStart(6,"0"), id=randomUUID();
  const value:Challenge={id,binding,digest:digest(id,binding,code),sentAt:now,expiresAt:now+ttl,attempts:0,state:"sending"};
  await tx.platformConfig.upsert({where:{key},create:{key,value:{...value}},update:{value:{...value}}});
  return {value,code};
}
export async function deliverWithdrawalOtp(userId:string,email:string,value:Challenge,code:string,amountUsd:number,lastFour:string) {
  const sent=await sendEmail({to:email,idempotencyKey:"withdrawal-otp/"+value.id,subject:"Fortia Hub : confirmez votre demande de retrait",html:`<p>Code de confirmation de votre demande de retrait de <strong>${amountUsd.toFixed(2)} USD</strong> vers le Mobile Money se terminant par ${lastFour} :</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p><p>Ce code expire dans 10 minutes. Ne le communiquez à personne. Si vous n’avez pas demandé ce retrait, ignorez ce message et sécurisez votre compte.</p>`});
  return prisma.$transaction(async tx=>{
    await lockWithdrawalAccount(tx,userId);
    const key=keyFor(userId), row=await tx.platformConfig.findUnique({where:{key}}), current=record(row?.value);
    if(!current||current.id!==value.id||current.state!=="sending")return false;
    const ready=sent&&current.expiresAt>Date.now();
    await tx.platformConfig.update({where:{key},data:{value:{...current,state:ready?"ready":"failed",digest:ready?current.digest:""}}});
    return ready;
  });
}
export async function consumeWithdrawalOtp(tx:Prisma.TransactionClient,userId:string,binding:string,id:unknown,code:unknown):Promise<boolean>{
  if(typeof id!=="string"||id.length!==36||typeof code!=="string"||!/^\d{6}$/.test(code))return false;
  const key=keyFor(userId),row=await tx.platformConfig.findUnique({where:{key}}),c=record(row?.value);
  if(!c||c.state!=="ready"||c.id!==id||c.expiresAt<=Date.now()||c.attempts>=5)return false;
  const valid=equals(c.binding,binding)&&equals(c.digest,digest(id,binding,code));
  const attempts=c.attempts+1;
  await tx.platformConfig.update({where:{key},data:{value:{...c,attempts,state:valid?"consumed":attempts>=5?"failed":"ready",digest:valid||attempts>=5?"":c.digest}}});
  return valid;
}
