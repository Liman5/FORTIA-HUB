import { createHash, createHmac, randomInt, timingSafeEqual } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/server/email";

export const accountEmailPurposes = ["enable-2fa", "disable-2fa", "change-password"] as const;
export type AccountEmailPurpose = typeof accountEmailPurposes[number];
type Stored = { emailDigest:string; hash: string; session: string; expiresAt: number; issuedAt: number; attempts: number };
type Db = Prisma.TransactionClient;
const key = (id:string, purpose:AccountEmailPurpose) => `otp:account:${id}:${purpose}`;
const digest = (s:string) => createHash("sha256").update(s).digest("hex");
const mac = (id:string,p:AccountEmailPurpose,session:string,issuedAt:number,code:string) => {
  const secret = process.env.JWT_SECRET || "";
  if (secret.length < 32) throw new Error("Account email verification unavailable");
  return createHmac("sha256",secret).update(JSON.stringify([id,p,session,issuedAt,code])).digest("hex");
};
const label: Record<AccountEmailPurpose,string> = {
  "enable-2fa": "activer votre authentification à deux facteurs",
  "disable-2fa": "désactiver votre authentification à deux facteurs",
  "change-password": "modifier votre mot de passe",
};
export async function sendAccountEmailChallenge(user:{id:string;email:string},sessionToken:string,purpose:AccountEmailPurpose) {
  const k=key(user.id,purpose);
  const now=Date.now();
  const session=digest(sessionToken);
  const code=String(randomInt(100000,1000000));
  const stored:Stored={emailDigest:digest(user.email.toLowerCase()),hash:mac(user.id,purpose,session,now,code),session,issuedAt:now,expiresAt:now+10*60_000,attempts:0};
  const previous=await prisma.platformConfig.findUnique({where:{key:k}});
  if (previous) {
    const old=previous.value as Stored;
    if (old.issuedAt > now-60_000) return false;
    const changed=await prisma.platformConfig.updateMany({where:{key:k,value:{equals:previous.value as Prisma.InputJsonValue}},data:{value:stored}});
    if(changed.count!==1)return false;
  } else {
    try { await prisma.platformConfig.create({data:{key:k,value:stored,description:"Confirmation e-mail de sécurité"}}); }
    catch (e) { if((e as {code?:string}).code==="P2002")return false; throw e; }
  }
  const sent=await sendEmail({to:user.email,subject:"Fortia Hub : confirmation de sécurité",html:`<h2>FORTIA HUB</h2><p>Pour ${label[purpose]}, saisissez ce code :</p><p style="font-size:28px;font-weight:bold">${code}</p><p>Ce code expire dans 10 minutes. Ne partagez jamais ce code. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.</p>`});
  if(!sent) await prisma.platformConfig.deleteMany({where:{key:k,value:{equals:stored}}});
  return sent;
}
export async function consumeAccountEmailChallenge(db:Db,userId:string,email:string,sessionToken:string,purpose:AccountEmailPurpose,code:string):Promise<boolean> {
  // Compare-and-swap for attempts and consumption, including concurrent requests.
  const k=key(userId,purpose);
  for(let retry=0;retry<8;retry++){
    const row=await db.platformConfig.findUnique({where:{key:k}});
    if(!row)return false;
    const s=row.value as Stored;
    if(s.emailDigest!==digest(email.toLowerCase())||s.session!==digest(sessionToken)||s.expiresAt<=Date.now()||s.attempts>=5||typeof s.hash!=="string"||! /^[a-f0-9]{64}$/.test(s.hash))return false;
    const actual=mac(userId,purpose,s.session,s.issuedAt,code);
    const valid=timingSafeEqual(Buffer.from(actual,"hex"),Buffer.from(s.hash,"hex"));
    const where={key:k,value:{equals:row.value as Prisma.InputJsonValue}};
    const result=valid?await db.platformConfig.deleteMany({where}):await db.platformConfig.updateMany({where,data:{value:{...s,attempts:s.attempts+1}}});
    if(result.count===1)return valid;
  }
  return false;
}
export async function notifyAccountSecurity(email:string,description:string){
  await sendEmail({to:email,subject:"Fortia Hub : modification de votre sécurité",html:`<h2>FORTIA HUB</h2><p>${description}</p><p>Si vous n'êtes pas à l'origine de cette opération, sécurisez immédiatement votre compte et contactez l'assistance.</p>`});
}
