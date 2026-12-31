// Isolated route test: all accounts and document paths synthetic, no external providers.
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readFileSync,readdirSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {PGLiteSocketServer} from "@electric-sql/pglite-socket";
const db=await PGlite.create();
const server=new PGLiteSocketServer({db,port:0,host:"127.0.0.1",maxConnections:1});
let prisma,checks=0;
const q=(sql,args=[])=>db.query(sql,args);
const eq=(a,b,m)=>{assert.deepEqual(a,b,m);checks++};
try{
 await db.exec("CREATE ROLE anon; CREATE ROLE authenticated;");
 for(const migration of readdirSync("prisma/migrations").sort()) if(migration.match(/^\d/))await db.exec(readFileSync("prisma/migrations/"+migration+"/migration.sql","utf8"));
 await server.start();
 process.env.DATABASE_URL="postgresql://postgres@"+server.getServerConn()+"/fortia_kyc_test?sslmode=disable";
 process.env.DATABASE_POOL_URL=process.env.DATABASE_URL;
 process.env.DATABASE_POOL_MAX="1";process.env.JWT_SECRET="fixture-only-professional-kyc-secret-0123456789";process.env.NODE_ENV="test";
 for(const key of Object.keys(process.env))if(/^(RESEND_|FIREBASE_|VAPID_|STRIPE_|SASPAY_|PAYSTACK_|FLUTTERWAVE_)/.test(key))delete process.env[key];
 const {NextRequest}=await import("next/server");
 ({prisma}=await import("../lib/prisma.ts"));
 const {signSessionToken,getCurrentUser}=await import("../lib/services/authSession.ts");
 const {POST}=await import("../app/api/platform/write/route.ts");
 const {GET:professional}=await import("../app/api/professional/route.ts");
 async function user(label,accountType="buyer",status="non_soumis"){
   const id=randomUUID(),email=label+"@example.invalid";
   await q("INSERT INTO users(id,email,password_hash,name,account_type,kyc_status) VALUES($1,$2,'synthetic',$3,$4::user_role,$5::kyc_status)",[id,email,label,accountType,status]);
   const token=await signSessionToken(id,email);
   await q("INSERT INTO sessions(user_id,token,expires_at) VALUES($1,$2,now()+interval '2 hours')",[id,token]);
   return {id,email,token};
 }
 async function admin(role){
   const id=randomUUID(),email=role+"@admin.invalid";
   await q("INSERT INTO admin_users(id,email,password_hash,name,role,updated_at) VALUES($1,$2,'synthetic',$3,$4,now())",[id,email,role,role]);
   const bearer=await signSessionToken(id,email);
   await q("INSERT INTO sessions(admin_user_id,token,expires_at) VALUES($1,$2,now()+interval '2 hours')",[id,bearer]);
   return {id,email,bearer};
 }
 const request=(actor,path,body)=>new NextRequest("http://localhost"+path,{method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json",...(actor?.token?{Cookie:"fh_session="+actor.token}:{}),...(actor?.bearer?{Authorization:"Bearer "+actor.bearer}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 async function write(actor,action,data,status){
   const res=await POST(request(actor,"/api/platform/write",{action,data}));
   const body=await res.json();
   eq(res.status,status,action+" "+JSON.stringify(body));
   return body;
 }
 const account=await user("personal"),other=await user("other"),company=await user("company","enterprise"),legacy=await user("legacy","buyer","approuve");
 const kycAdmin=await admin("kyc"),financeAdmin=await admin("financier");
 const path=(id)=>"kyc-documents/kyc-"+id+"-"+randomUUID()+"/fixture.png";
 const dossier=(id,kind="freelance")=>({applicantType:kind,firstName:"Test",lastName:"Fixture",phone:"+22890000000",country:"Togo",address:"Lome fixture",documentType:"CNI",documentNumber:"ABC123456",idExpirationDate:"2099-01-01",idRectoUrl:path(id),idVersoUrl:path(id),selfieUrl:path(id),...(kind==="enterprise"?{repRole:"Gérant",companyName:"Company Fixture",legalForm:"SARL",rccmNumber:"TEST-FIXTURE",companyDocUrl:path(id)}:{})});
 const session=a=>getCurrentUser(request(a,"/api/auth/session"));
 eq((await session(account)).kycStatus,"non_soumis");
 eq((await session(legacy)).kycStatus,"non_soumis","bare account badge/status insufficient");
 const empty=await professional(request(account,"/api/professional"));eq(empty.status,200);eq((await empty.json()).kyc,false);
 await write(null,"submit-vendor-app",{storeName:"Fixture",storeCategory:"Digital"},401);
 await write(account,"submit-vendor-app",{storeName:"Fixture",storeCategory:"Digital"},403);
 await write(account,"create-training-center",{centerName:"Fixture Academy"},403);
 await write(account,"create-product",{title:"Fixture product"},403);
 await write(account,"update-freelance-profile",{title:"Fixture profile",bio:"Fixture biography"},403);
 await write(account,"update-enterprise-profile",{companyName:"Fake company"},403);
 await write(account,"submit-kyc",{...dossier(account.id),idRectoUrl:"#"},400);
 await write(account,"submit-kyc",{...dossier(account.id),idRectoUrl:path(other.id)},403);
 await write(account,"submit-kyc",{...dossier(account.id),idExpirationDate:"2025-01-01"},400);
 const created=await write(account,"submit-kyc",{...dossier(account.id),applicantId:other.id,email:other.email},200);
 eq((await prisma.kycSubmission.findUnique({where:{id:created.id}})).applicantId,account.id);
 eq((await prisma.kycSubmission.findUnique({where:{id:created.id}})).email,account.email);
 eq((await session(account)).kycStatus,"en_attente");
 await write(account,"submit-kyc",dossier(account.id),409);
 await write(account,"approve-kyc",{id:created.id},403);
 await write(financeAdmin,"approve-kyc",{id:created.id},403);
 await write(kycAdmin,"approve-kyc",{id:created.id,userId:other.id},200);
 eq((await session(account)).kycStatus,"approuve");eq((await session(account)).verificationKind,"freelance");
 eq((await session(other)).kycStatus,"non_soumis");
 eq(await prisma.freelanceProfile.count({where:{userId:account.id}}),0);
 eq(await prisma.enterpriseProfile.count({where:{userId:account.id}}),0);
 eq(await prisma.store.count({where:{vendorId:account.id}}),0);
 await write(kycAdmin,"approve-kyc",{id:created.id},409);
 const professionalResponse=await professional(request(account,"/api/professional"));eq(professionalResponse.status,200);eq((await professionalResponse.json()).kyc,true);
 const pending=await prisma.vendorApplication.create({data:{userId:account.id,applicantName:"Fixture",email:account.email,storeName:"Legacy pending",storeCategory:"Digital",status:"En_attente"}});
 const activated=await write(account,"submit-vendor-app",{storeName:"Fixture Boutique",storeCategory:"Digital",email:other.email,userId:other.id},200);
 eq((await prisma.store.findUnique({where:{id:activated.storeId}})).vendorId,account.id);
 eq(activated.id,pending.id);eq((await prisma.vendorApplication.findUnique({where:{id:pending.id}})).status,"Approuve");
 await write(account,"submit-vendor-app",{storeName:"Duplicate",storeCategory:"Digital"},409);
 await write(account,"create-training-center",{centerName:"Fixture Academy"},200);
 await write(account,"update-freelance-profile",{title:"Fixture profile",bio:"Fixture biography"},200);
 await write(account,"update-enterprise-profile",{companyName:"Fake company"},403);
 await write(account,"submit-kyc",dossier(account.id,"enterprise"),429);
 await q("DELETE FROM rate_limit_counters WHERE key=$1",["write:submit-kyc:user:"+account.id]);
 await write(account,"submit-kyc",dossier(account.id,"enterprise"),409);
 await write(company,"submit-kyc",dossier(company.id),400);
 const enterprise=await write(company,"submit-kyc",dossier(company.id,"enterprise"),200);
 await write(kycAdmin,"reject-kyc",{id:enterprise.id,reason:"Photo illisible, à refaire."},200);
 eq((await session(company)).kycStatus,"rejete");
 const renewed=await write(company,"submit-kyc",dossier(company.id,"enterprise"),200);
 await write(kycAdmin,"approve-kyc-full",{id:renewed.id},200);
 eq((await session(company)).verificationKind,"enterprise");
 await write(company,"update-enterprise-profile",{companyName:"Unrelated name"},403);
 await write(company,"update-enterprise-profile",{companyName:"Company Fixture"},200);
 await write(company,"update-freelance-profile",{title:"Company services",bio:"Fixture biography"},200);
 const unbound=await prisma.kycSubmission.create({data:{applicantType:"freelance",applicantName:"Legacy",email:other.email,documentType:"CNI",documentNumber:"TEST123"}});
 await write(kycAdmin,"approve-kyc-full",{id:unbound.id,userId:other.id},409);
 eq((await session(other)).kycStatus,"non_soumis");
 eq(await prisma.payoutRequest.count(),0);
 console.log("Professional KYC isolated route checks:",checks);
}finally{
 if(prisma)await prisma.$disconnect();
 await server.stop();
 await db.close();
}
