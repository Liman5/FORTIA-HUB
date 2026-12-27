// Disposable HTTP integration setup only. Never run on a shared or production DB.
import { assertIsolatedTestEnvironment, assertTestServerIsolation } from "./guard-test-environment.mjs";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { SignJWT } from "jose";
import { randomUUID } from "node:crypto";
assertIsolatedTestEnvironment();
await assertTestServerIsolation();
if (!process.env.JWT_SECRET || process.env.PAYMENTS_LIVE_ENABLED === "true") {
  throw new Error("Provide the local test JWT secret and keep live payments disabled.");
}
const db=process.env.DATABASE_POOL_URL||process.env.DATABASE_URL;
const p=new PrismaClient({adapter:new PrismaPg({connectionString:db})});
const tag="http-fixture-"+randomUUID();
const token=async ({id,email},admin=false)=>{
  const jwt=await new SignJWT({email}).setProtectedHeader({alg:"HS256"}).setSubject(id).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(process.env.JWT_SECRET));
  await p.session.create({data:{...(admin?{adminUserId:id}:{userId:id}),token:jwt,expiresAt:new Date(Date.now()+3600000)}});
  return jwt;
};
try {
  // Schema-only databases lack the data seed from 20261120090000_phase2_payments.
  // Never overwrite a preexisting tariff, even in the disposable DB.
  for(const data of [
    {code:"storage_10gb",label:"10 GB de stockage vidéo",amountMinor:300,currency:"USD",isActive:true,metadata:{gb:10}},
    {code:"center_fee",label:"Frais de création du centre de formation",amountMinor:200,currency:"USD",isActive:true,metadata:{}},
  ]){
    const row=await p.pricePlan.upsert({where:{code:data.code},create:data,update:{}});
    if(row.amountMinor!==data.amountMinor||row.currency!==data.currency||!row.isActive)throw new Error("Unexpected isolated tariff: "+data.code);
  }
  const user=label=>p.user.create({data:{email:tag+"-"+label+"@example.invalid",passwordHash:"test-not-used",name:label}});
  const admin=role=>p.adminUser.create({data:{email:tag+"-"+role+"@admin.invalid",passwordHash:"test-not-used",name:role,role}});
  const m=await user("member"),o=await user("other"),s=await admin("superviseur"),k=await admin("kyc"),a=await admin("general");
  const course=await p.course.create({data:{title:"Synthetic course",slug:tag,categoryLabel:"Test",instructorId:o.id}});
  // Caller passes returned temporary values to test-write-authorization only; do not log them.
  console.log(JSON.stringify({TEST_MEMBER_COOKIE:"fh_session="+await token(m),TEST_MEMBER_ID:m.id,TEST_OTHER_MEMBER_ID:o.id,TEST_OTHER_COURSE_ID:course.id,TEST_SUPERVISOR_TOKEN:await token(s,true),TEST_KYC_ADMIN_TOKEN:await token(k,true),TEST_ADMIN_TOKEN:await token(a,true)}));
} finally { await p.$disconnect(); }
