const {PGlite}=require("@electric-sql/pglite"),{PrismaPGlite}=require("pglite-prisma-adapter"),from=require("module").createRequire(process.cwd()+"/package.json"),{PrismaClient}=from("@prisma/client"),assert=require("node:assert/strict");
(async()=>{
 delete process.env.DATABASE_URL;delete process.env.DATABASE_POOL_URL;delete process.env.ADMIN_EMAILS;process.env.NODE_ENV="test";process.env.JWT_SECRET="isolated-legal-module-test-only-synthetic-secret";
 const db=new PGlite();
 const sql=require("child_process").execFileSync(process.execPath,["node_modules/prisma/build/index.js","migrate","diff","--from-empty","--to-schema","prisma/schema.prisma","--script"],{encoding:"utf8"});assert.ok(sql.includes("-- CreateSchema"));await db.exec(sql.slice(sql.indexOf("-- CreateSchema")));
 const p=global.prisma=new PrismaClient({adapter:new PrismaPGlite(db)});
 try {
   assert.equal(from("./lib/prisma").prisma,p);
   const {NextRequest}=from("next/server"),{signSessionToken}=from("./lib/services/authSession");
   const pub=from("./app/api/legal/route.ts"),adm=from("./app/api/admin/legal/route.ts");
   const legal=from("./lib/server/legal"),types=from("./lib/data/legal");
   const {pickPublicPlatformConfig,isSensitivePlatformConfigKey}=from("./lib/server/publicPlatformConfig");
   const member=await p.user.create({data:{name:"Member test",email:"legal-member@example.invalid",passwordHash:"invalid"}}),memberToken=await signSessionToken(member.id,member.email);
   const expiresAt=new Date(Date.now()+3600000);
   await p.session.create({data:{userId:member.id,token:memberToken,expiresAt}});
   for(const role of ["general","superadmin","finance","kyc","superviseur","disabled"]){
     const u=await p.adminUser.create({data:{name:role,email:role+"@example.invalid",passwordHash:"invalid",role:role==="disabled"?"general":role,isActive:role!=="disabled"}});
     await p.session.create({data:{adminUserId:u.id,token:role+"-fixture",expiresAt}});
   }
   const publicRequest=async()=>{const r=await pub.GET();assert.equal(r.headers.get("cache-control"),"no-store");return {status:r.status,data:await r.json()}};
   const request=async(method="GET",payload,headers={})=>{
     const r=await adm[method](new NextRequest("http://localhost/api/admin/legal",{method,headers:{...(method==="PUT"?{"Content-Type":"application/json","x-fortia":"legal"}:{}),...headers},...(method==="PUT"?{body:JSON.stringify(payload)}:{})}));
     assert.equal(r.headers.get("cache-control"),"private, no-store");return {status:r.status,data:await r.json()};
   };
   const auth={Authorization:"Bearer general-fixture"};const memberAuth={Cookie:"fh_session="+memberToken};
   const publicFirst=await publicRequest();assert.equal(publicFirst.status,200);assert.equal(publicFirst.data.version,"internal-test-v1");assert.equal(publicFirst.data.internalTest,true);
   assert.ok(publicFirst.data.terms.length>5000&&publicFirst.data.privacy.length>5000);
   const initial=(await request("GET",undefined,auth));assert.equal(initial.status,200);assert.deepEqual(initial.data.published,publicFirst.data);assert.equal(initial.data.draft.revision,"");assert.equal(initial.data.history.length,1);
   assert.equal((await request()).status,401);
   assert.equal((await request("GET",undefined,memberAuth)).status,403);
   assert.equal((await request("GET",undefined,{...memberAuth,...auth})).status,403);
   for(const role of ["finance","kyc","superviseur"])assert.equal((await request("GET",undefined,{Authorization:"Bearer "+role+"-fixture"})).status,403);
   assert.equal((await request("GET",undefined,{Authorization:"Bearer disabled-fixture"})).status,401);
   assert.equal((await request("GET",undefined,{Authorization:"Bearer superadmin-fixture"})).status,200);
   const newDraft={action:"save",revision:"",terms:"## Article test\nDocument CGU non public",privacy:"Politique test non publique"};
   assert.equal((await request("PUT",newDraft,memberAuth)).status,403);
   assert.equal((await request("PUT",newDraft,{...auth,"sec-fetch-site":"cross-site"})).status,403);
   assert.equal((await request("PUT",newDraft,{...auth,"x-fortia":"wrong"})).status,403);
   assert.equal((await request("PUT",{...newDraft,terms:"   "},auth)).status,400);
   assert.equal((await request("PUT",{...newDraft,terms:"a".repeat(types.LEGAL_MAX_LENGTH+1)},auth)).status,400);
   assert.equal((await request("PUT",{action:"publish",revision:"",internalTest:true,confirmed:true},auth)).status,400);
   const saved=await request("PUT",newDraft,auth);assert.equal(saved.status,200,JSON.stringify(saved.data));assert.equal(saved.data.draft.terms,newDraft.terms);assert.ok(saved.data.draft.revision);assert.deepEqual((await publicRequest()).data,publicFirst.data);
   assert.equal((await request("PUT",newDraft,auth)).status,409);
   assert.equal((await request("PUT",{action:"publish",revision:saved.data.draft.revision,internalTest:true,confirmed:false},auth)).status,400);
   const published=await request("PUT",{action:"publish",revision:saved.data.draft.revision,internalTest:true,confirmed:true},auth);assert.equal(published.status,200,JSON.stringify(published.data));assert.notEqual(published.data.published.version,publicFirst.data.version);
   assert.equal(published.data.published.terms,newDraft.terms);assert.equal(published.data.history.length,2);assert.deepEqual((await publicRequest()).data,published.data.published);
   assert.equal((await request("PUT",{action:"publish",revision:saved.data.draft.revision,internalTest:true,confirmed:true},auth)).status,409);
   const archive=await p.platformConfig.findUnique({where:{key:types.LEGAL_VERSION_PREFIX+publicFirst.data.version}});assert.deepEqual(archive.value,publicFirst.data);
   await assert.rejects(()=>legal.ensureLegalVersion({...publicFirst.data,terms:"mutation"},p),/Legal version mismatch/);
   assert.deepEqual((await p.platformConfig.findUnique({where:{key:types.LEGAL_VERSION_PREFIX+publicFirst.data.version}})).value,publicFirst.data);
   const rows=await p.platformConfig.findMany({where:{key:{startsWith:"private:legal"}}});assert.ok(rows.every(r=>isSensitivePlatformConfigKey(r.key)));assert.equal(pickPublicPlatformConfig(rows).length,0);assert.ok(isSensitivePlatformConfigKey(types.legalAcceptanceKey(member.id)));
   const current=await p.platformConfig.findUnique({where:{key:types.LEGAL_CURRENT_KEY}});
   await p.platformConfig.update({where:{key:types.LEGAL_CURRENT_KEY},data:{value:{version:"missing-version"}}});assert.equal((await publicRequest()).status,503);
   await p.platformConfig.update({where:{key:types.LEGAL_CURRENT_KEY},data:{value:{version:"not ok"}}});assert.equal((await publicRequest()).status,503);
   await p.platformConfig.update({where:{key:types.LEGAL_CURRENT_KEY},data:{value:current.value}});assert.equal((await publicRequest()).status,200);
   await p.platformConfig.delete({where:{key:types.LEGAL_CURRENT_KEY}});
   assert.deepEqual((await publicRequest()).data,publicFirst.data);
   await p.platformConfig.update({where:{key:types.LEGAL_VERSION_PREFIX+publicFirst.data.version},data:{value:{...publicFirst.data,version:"unexpected"}}});assert.equal((await publicRequest()).status,503);
   // Simulate actual data layer failure, not network/provider calls.
   const delegate=p.platformConfig,original=delegate.findUnique;delegate.findUnique=async()=>{throw Error("synthetic DB outage")};
   try{assert.equal((await publicRequest()).status,503);}finally{delegate.findUnique=original}
   console.log("PASS legal real isolated PGlite: default, role/access checks, CSRF, malformed/oversized payload, save draft only, stale revision, explicit publication, immutable archive, secret prefix filtering, corrupt pointer/DB outage fail closed.");
 }finally{await p.$disconnect();await db.close();}
})().catch(error=>{console.error(error);process.exitCode=1});