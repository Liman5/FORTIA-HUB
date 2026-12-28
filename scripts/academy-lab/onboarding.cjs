// Actual Next.js route and persistence, isolated embedded PostgreSQL; no network or production credentials.
const {PGlite}=require("@electric-sql/pglite"),{PrismaPGlite}=require("pglite-prisma-adapter"),from=require("module").createRequire(process.cwd()+"/package.json"),{PrismaClient}=from("@prisma/client"),assert=require("node:assert/strict");
(async()=>{
 delete process.env.DATABASE_URL;delete process.env.DATABASE_POOL_URL;
 process.env.NODE_ENV="test";process.env.JWT_SECRET="isolated-synthetic-onboarding-test-secret-only";
 const db=new PGlite();
 const sql=require("child_process").execFileSync(process.execPath,["node_modules/prisma/build/index.js","migrate","diff","--from-empty","--to-schema","prisma/schema.prisma","--script"],{encoding:"utf8"});
 assert.ok(sql.includes("-- CreateSchema"));await db.exec(sql.slice(sql.indexOf("-- CreateSchema")));
 const p=global.prisma=new PrismaClient({adapter:new PrismaPGlite(db)});
 try{
  assert.equal(from("./lib/prisma").prisma,p);
  const {NextRequest}=from("next/server");
  const {signSessionToken}=from("./lib/services/authSession");
  const {POST}=from("./app/api/auth/onboarding/route.ts");
  const {onboardingKey}=from("./lib/data/registrationOnboarding");
  async function actor(name,accountType="buyer"){
    const user=await p.user.create({data:{name,email:name+"@example.invalid",accountType,passwordHash:"invalid"}});
    const token=await signSessionToken(user.id,user.email);
    await p.session.create({data:{userId:user.id,token,expiresAt:new Date(Date.now()+3600000)}});
    return {user,token};
  }
  const a=await actor("fixture-a"),b=await actor("fixture-b"),company=await actor("fixture-enterprise","enterprise");
  async function api(body,who,extra={}){
    const headers={"Content-Type":"application/json","X-Fortia-Onboarding":"1",...extra};
    if(who)headers.Cookie="fh_session="+who.token;
    const r=await POST(new NextRequest("http://localhost/api/auth/onboarding",{method:"POST",headers,body:JSON.stringify(body)}));
    return {status:r.status,body:await r.json()};
  }
  const check=async(promise,status)=>{const result=await promise;assert.equal(result.status,status,JSON.stringify(result.body));return result.body};
  await check(api({intent:"seller"}),401);
  await check(api({intent:"seller"},company),403);
  await check(api({intent:"seller"},a,{"X-Fortia-Onboarding":"0"}),400);
  await check(api({intent:"seller"},a,{"Sec-Fetch-Site":"cross-site"}),400);
  await check(api({intent:"seller",owner:b.user.id},a),400);
  await check(api({intent:"seller",kycStatus:"approuve"},a),400);
  await check(api({intent:"admin"},a),400);
  await check(api({},a),400);
  assert.equal(await p.platformConfig.count(),0);
  assert.deepEqual(await check(api({intent:"seller",source:"tiktok"},a),200),{success:true});
  assert.deepEqual((await p.platformConfig.findUnique({where:{key:onboardingKey(a.user.id)}})).value,{intent:"seller",source:"tiktok"});
  await check(api({source:"whatsapp"},b),200);
  assert.deepEqual((await p.platformConfig.findUnique({where:{key:onboardingKey(b.user.id)}})).value,{source:"whatsapp"});
  await check(api({intent:"client"},a),200);
  assert.equal(await p.platformConfig.count(),2);
  assert.deepEqual((await p.platformConfig.findUnique({where:{key:onboardingKey(a.user.id)}})).value,{intent:"client"});
  const after=await p.user.findUnique({where:{id:a.user.id}});
  assert.equal(after.accountType,"buyer");assert.equal(after.kycStatus,"non_soumis");assert.equal(after.badge,"none");
  assert.equal(await p.store.count(),0);assert.equal(await p.vendorApplication.count(),0);assert.equal(await p.freelanceProfile.count(),0);assert.equal(await p.kycSubmission.count(),0);
  const {requestAccountDeletion,processDeletionRequestNow}=from("./lib/modules/admin/platformDeletion.ts");
  const req=await requestAccountDeletion({userId:a.user.id,origin:"user"});
  await check(api({source:"facebook"},a),403);
  await p.pendingDeletion.update({where:{id:req.id},data:{deleteAt:new Date(Date.now()-1000)}});
  await processDeletionRequestNow(req.id);
  assert.equal(await p.platformConfig.findUnique({where:{key:onboardingKey(a.user.id)}}),null);
  assert.ok(await p.platformConfig.findUnique({where:{key:onboardingKey(b.user.id)}}));
  await check(api({intent:"seller"},a),401);
  console.log("PASS: private optional onboarding: actual session authorization, CSRF header, whitelist/no privileges, repeat write, isolation, deletion and session revocation.");
 }finally{await p.$disconnect();await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
