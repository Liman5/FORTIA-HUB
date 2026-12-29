import "server-only";
// Server-only registration email confirmation. No user-facing code or token is logged.
import {createHmac,randomBytes,randomInt,timingSafeEqual} from "node:crypto";
import {SignJWT,jwtVerify} from "jose";
import type {Prisma} from "@prisma/client";
import {prisma} from "@/lib/prisma";

const OTP_PREFIX="otp:email:";
const PROOF_PREFIX="otp:signup-proof:";
const OTP_TTL_MS=10*60*1000;
const RESEND_COOLDOWN_MS=60*1000;
const OTP_MAX_ATTEMPTS=5;
const TOKEN_PURPOSE="email-verified";
const TOKEN_TTL_SECONDS=30*60;

type StoredOtp={version:2;hash:string;salt:string;expiresAt:number;attempts:number;createdAt:number};
type Proof={purpose:typeof TOKEN_PURPOSE;jti:string;expiresAt:number};
export class EmailOtpCooldownError extends Error {constructor(){super("Patientez une minute avant de demander un nouveau code.");this.name="EmailOtpCooldownError";}}
export function normalizeEmail(email:string){return String(email||"").trim().toLowerCase();}
export function isEmailVerificationRequired():boolean{
  const mode=String(process.env.EMAIL_VERIFICATION_MODE||"").trim().toLowerCase();
  if(mode!=="off")return true;
  return !!String(process.env.RESEND_API_KEY||"").trim();
}
const otpKey=(email:string)=>OTP_PREFIX+normalizeEmail(email);
const proofKey=(email:string)=>PROOF_PREFIX+normalizeEmail(email);
function signingKey(){
  const secret=process.env.JWT_SECRET;
  if(!secret||secret.length<32)throw new Error("Configuration de vérification e-mail indisponible.");
  return new TextEncoder().encode(secret);
}
function digest(email:string,code:string,salt:string){
  return createHmac("sha256",signingKey()).update(JSON.stringify([TOKEN_PURPOSE,email,salt,code])).digest("hex");
}
function sameHex(a:string,b:string){
  if(!/^[a-f0-9]{64}$/i.test(a)||!/^[a-f0-9]{64}$/i.test(b))return false;
  return timingSafeEqual(Buffer.from(a,"hex"),Buffer.from(b,"hex"));
}
function decode(value:unknown):StoredOtp|null {
  if(!value||typeof value!=="object")return null;
  const v=value as Partial<StoredOtp>;
  if(v.version!==2||typeof v.hash!=="string"||typeof v.salt!=="string"||!Number.isSafeInteger(v.expiresAt)||!Number.isSafeInteger(v.attempts)||!Number.isSafeInteger(v.createdAt)||v.attempts!<0)return null;
  return v as StoredOtp;
}
async function lockConfig(tx:Prisma.TransactionClient,key:string){
  await tx.$queryRaw`SELECT id FROM platform_config WHERE key = ${key} FOR UPDATE`;
  return tx.platformConfig.findUnique({where:{key},select:{value:true}});
}
export async function issueEmailOtp(email:string):Promise<string>{
  const normalized=normalizeEmail(email);
  const code=String(randomInt(100000,1000000));
  const salt=randomBytes(16).toString("hex");
  const now=Date.now();
  const stored:StoredOtp={version:2,hash:digest(normalized,code,salt),salt,expiresAt:now+OTP_TTL_MS,attempts:0,createdAt:now};
  await prisma.$transaction(async tx=>{
    const key=otpKey(normalized);
    const inserted=await tx.platformConfig.createMany({data:[{key,value:stored,description:"Confirmation e-mail de l'inscription, empreinte HMAC"}],skipDuplicates:true});
    if(!inserted.count){
      const previous=decode((await lockConfig(tx,key))?.value);
      if(previous&&now-previous.createdAt<RESEND_COOLDOWN_MS)throw new EmailOtpCooldownError();
      await tx.platformConfig.upsert({where:{key},create:{key,value:stored,description:"Confirmation e-mail de l'inscription, empreinte HMAC"},update:{value:stored}});
    }
    // Resending a code supersedes a still-unused registration proof.
    await tx.platformConfig.deleteMany({where:{key:proofKey(normalized)}});
  });
  return code;
}
/** Invalidate only the exact challenge whose send failed, not a newer request. */
export async function revokeIssuedEmailOtp(email:string,code:string):Promise<void>{
  const normalized=normalizeEmail(email);
  await prisma.$transaction(async tx=>{
    const key=otpKey(normalized),stored=decode((await lockConfig(tx,key))?.value);
    if(stored&&sameHex(digest(normalized,code,stored.salt),stored.hash))await tx.platformConfig.deleteMany({where:{key}});
  });
}
export type VerifyOtpResult={ok:true;verificationToken:string;email:string}|{ok:false;reason:"missing"|"expired"|"invalid"|"too_many_attempts"};
export async function verifyEmailOtp(email:string,code:string):Promise<VerifyOtpResult>{
  const normalized=normalizeEmail(email),clean=String(code).trim();
  if(!/^\d{6}$/.test(clean))return {ok:false,reason:"invalid"};
  return prisma.$transaction(async tx=>{
    const key=otpKey(normalized),stored=decode((await lockConfig(tx,key))?.value);
    if(!stored)return {ok:false,reason:"missing"} as const;
    const now=Date.now();
    if(now>=stored.expiresAt)return {ok:false,reason:"expired"} as const;
    if(stored.attempts>=OTP_MAX_ATTEMPTS)return {ok:false,reason:"too_many_attempts"} as const;
    if(!sameHex(digest(normalized,clean,stored.salt),stored.hash)){
      const attempts=stored.attempts+1;
      await tx.platformConfig.update({where:{key},data:{value:{...stored,attempts}}});
      return {ok:false,reason:attempts>=OTP_MAX_ATTEMPTS?"too_many_attempts":"invalid"} as const;
    }
    const jti=randomBytes(24).toString("hex"),expiresAt=now+TOKEN_TTL_SECONDS*1000;
    const proof:Proof={purpose:TOKEN_PURPOSE,jti,expiresAt};
    const verificationToken=await new SignJWT({purpose:TOKEN_PURPOSE}).setProtectedHeader({alg:"HS256"}).setSubject(normalized).setJti(jti).setIssuedAt().setExpirationTime(Math.floor(expiresAt/1000)).sign(signingKey());
    // Keep the exhausted challenge briefly to retain the cooldown; a successful code cannot be replayed.
    await tx.platformConfig.update({where:{key},data:{value:{...stored,attempts:OTP_MAX_ATTEMPTS}}});
    await tx.platformConfig.upsert({where:{key:proofKey(normalized)},create:{key:proofKey(normalized),value:proof,description:"Preuve d'inscription à usage unique"},update:{value:proof}});
    return {ok:true,verificationToken,email:normalized} as const;
  });
}
async function readToken(token:unknown,expectedEmail:string):Promise<{email:string;jti:string}|null>{
  if(typeof token!=="string"||!token)return null;
  try{
    const {payload}=await jwtVerify(token,signingKey(),{algorithms:["HS256"]});
    const email=normalizeEmail(String(payload.sub||""));
    if(payload.purpose!==TOKEN_PURPOSE||!email||email!==normalizeEmail(expectedEmail)||typeof payload.jti!=="string"||!/^[a-f0-9]{48}$/.test(payload.jti))return null;
    return {email,jti:payload.jti};
  }catch{return null;}
}
function matchesProof(value:unknown,jti:string){
  const p=value as Partial<Proof>|null;
  return !!p&&p.purpose===TOKEN_PURPOSE&&p.jti===jti&&typeof p.expiresAt==="number"&&Number.isSafeInteger(p.expiresAt)&&p.expiresAt>Date.now();
}
export async function verifyEmailVerificationToken(token:string,expectedEmail:string):Promise<string|null>{
  const verified=await readToken(token,expectedEmail);
  if(!verified)return null;
  const row=await prisma.platformConfig.findUnique({where:{key:proofKey(verified.email)},select:{value:true}});
  return matchesProof(row?.value,verified.jti)?verified.email:null;
}
/** Must be called inside the same transaction as creating the new account. */
export async function consumeEmailVerificationToken(token:unknown,expectedEmail:string,tx:Prisma.TransactionClient):Promise<boolean>{
  const verified=await readToken(token,expectedEmail);
  if(!verified)return false;
  const key=proofKey(verified.email),row=await lockConfig(tx,key);
  if(!matchesProof(row?.value,verified.jti))return false;
  await tx.platformConfig.deleteMany({where:{key}});
  return true;
}
