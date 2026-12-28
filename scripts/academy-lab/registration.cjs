const {PGlite}=require("@electric-sql/pglite"),{PrismaPGlite}=require("pglite-prisma-adapter"),from=require("module").createRequire(process.cwd()+"/package.json"),{PrismaClient}=from("@prisma/client"),assert=require("node:assert/strict");
(async()=>{
 for(const key of ["DATABASE_URL","DATABASE_POOL_URL","RESEND_API_KEY","SUPABASE_URL","SUPABASE_ANON_KEY","SUPABASE_SERVICE_ROLE_KEY"])delete process.env[key];
 process.env.NODE_ENV="test";process.env.JWT_SECRET="isolated-synthetic-registration-test-secret";process.env.EMAIL_VERIFICATION_MODE="off";
 const db=new PGlite();
 const sql=require("child_process").execFileSync(process.execPath,["node_modules/prisma/build/index.js","migrate","diff","--from-empty","--to-schema","prisma/schema.prisma","--script"],{encoding:"utf8"});
 assert.ok(sql.includes("-- CreateSchema"));await db.exec(sql.slice(sql.indexOf("-- CreateSchema")));
 const p=global.prisma=new PrismaClient({adapter:new PrismaPGlite(db)});
 try{
  assert.equal(from("./lib/prisma").prisma,p);const {NextRequest}=from("next/server");
  const {POST}=from("./app/api/auth/route.ts");
  const pass="Example!123";
  const call=async(data)=>{const response=await POST(new NextRequest("http://localhost/api/auth",{method:"POST",headers:{"Content-Type":"application/json","x-forwarded-for":"127.0.0.1"},body:JSON.stringify(data)}),{});return {status:response.status,body:await response.json(),cookie:response.headers.get("set-cookie")};};
  const base={action:"register",password:pass,name:"Synthetic test",phone:"+228 90 12 34 56",legalVersion:"internal-test-v1",acceptedLegal:true};
  for(const [type,expected] of [["buyer","buyer"],["freelance","buyer"],["enterprise","enterprise"]]){
   const result=await call({...base,email:type+"@example.invalid",accountType:type});
   assert.equal(result.status,201,JSON.stringify(result.body));assert.equal(result.body.user.accountType,expected);
   assert.equal(result.body.user.phone,"+22890123456");assert.ok(result.cookie?.includes("fh_session="));
   const dbUser=await p.user.findUnique({where:{id:result.body.user.id}});
   assert.equal(dbUser.kycStatus,"non_soumis");assert.equal(dbUser.accountType,expected);assert.equal(dbUser.phone,"+22890123456");
  }
  for(const phone of ["",undefined,"+228123"]){const result=await call({...base,email:"bad@example.invalid",phone});assert.equal(result.status,400);}
  const admin=await call({...base,accountType:"admin",email:"admin-attempt@example.invalid"});assert.equal(admin.status,400);
  const stale=await call({...base,legalVersion:"old",email:"stale@example.invalid"});assert.equal(stale.status,409);
  const absent=await call({...base,acceptedLegal:false,email:"no-consent@example.invalid"});assert.equal(absent.status,400);
  assert.equal(await p.platformConfig.count({where:{key:{startsWith:"private:legal-acceptance:"}}}),3);
  assert.equal(await p.user.count(),3);assert.equal(await p.store.count(),0);assert.equal(await p.freelanceProfile.count(),0);assert.equal(await p.enterpriseProfile.count(),0);
  console.log("PASS: real auth route, two account types, stale freelance becomes buyer, normalized mandatory international phone, sessions and unverified identity; no privilege/profile/store creation.");
 }finally{await p.$disconnect();await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1});