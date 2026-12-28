const {PGlite}=require("@electric-sql/pglite"),{PrismaPGlite}=require("pglite-prisma-adapter"),from=require("module").createRequire(process.cwd()+"/package.json"),{PrismaClient}=from("@prisma/client"),assert=require("node:assert/strict");
(async()=>{
 delete process.env.DATABASE_URL;delete process.env.DATABASE_POOL_URL;delete process.env.ADMIN_EMAILS;
 process.env.NODE_ENV="test";process.env.JWT_SECRET="isolated-synthetic-country-stats-test-only";
 const db=new PGlite();
 const sql=require("child_process").execFileSync(process.execPath,["node_modules/prisma/build/index.js","migrate","diff","--from-empty","--to-schema","prisma/schema.prisma","--script"],{encoding:"utf8"});assert.ok(sql.includes("-- CreateSchema"));await db.exec(sql.slice(sql.indexOf("-- CreateSchema")));
 const p=global.prisma=new PrismaClient({adapter:new PrismaPGlite(db)});
 try{
  assert.equal(from("./lib/prisma").prisma,p);
  const {NextRequest}=from("next/server");
  const {signSessionToken}=from("./lib/services/authSession");
  const {GET}=from("./app/api/admin/platform-users/countries/route.ts");
  const make=(i,phone,extra={})=>({name:"Synthetic fixture",email:`country-${i}@example.invalid`,passwordHash:"invalid",phone,...extra});
  const all=Array.from({length:1001},(_,i)=>make(i,"+22890123456"));
  await p.user.createMany({data:[...all,make("fr","+33612345678"),make("ca","+14165550123"),make("us","+12025550123"),make("ambiguous","+18005550123"),make("missing",""),make("local","90123456"),make("invalid","+228000"),make("demo","+33612345678",{isDemo:true}),make("anonymized","+14165550123",{accountStatus:"anonymized",isActive:false})]});
  const fixtures=await p.user.findMany({where:{email:{in:["country-0@example.invalid","country-fr@example.invalid","country-us@example.invalid","country-ca@example.invalid","country-demo@example.invalid","country-anonymized@example.invalid"]}},select:{id:true,email:true}});
  const sourceByEmail={"country-0@example.invalid":"facebook","country-fr@example.invalid":"facebook","country-us@example.invalid":"tiktok","country-ca@example.invalid":"untrusted","country-demo@example.invalid":"youtube","country-anonymized@example.invalid":"instagram"};
  await p.platformConfig.createMany({data:[...fixtures.map(user=>({key:"private:onboarding:"+user.id,value:{source:sourceByEmail[user.email],intent:"client",unknown:"never exposed"}})),{key:"private:onboarding:missing-user",value:{source:"instagram"}}]});
  const member=await p.user.findUnique({where:{email:"country-0@example.invalid"}});
  const token=await signSessionToken(member.id,member.email);
  const date=new Date(Date.now()+3600000);
  await p.session.create({data:{userId:member.id,token,expiresAt:date}});
  const admin=await p.adminUser.create({data:{name:"Admin fixture",email:"admin@example.invalid",passwordHash:"invalid",role:"general"}});
  const limited=await p.adminUser.create({data:{name:"Finance fixture",email:"finance@example.invalid",passwordHash:"invalid",role:"finance"}});
  const disabled=await p.adminUser.create({data:{name:"Disabled fixture",email:"disabled@example.invalid",passwordHash:"invalid",role:"general",isActive:false}});
  for(const [user,t] of [[admin,"admin-fixture"],[limited,"finance-fixture"],[disabled,"disabled-fixture"]])await p.session.create({data:{adminUserId:user.id,token:t,expiresAt:date}});
  const request=async(headers={})=>{const response=await GET(new NextRequest("http://localhost/api/admin/platform-users/countries",{headers}));assert.equal(response.headers.get("cache-control"),"private, no-store");return {status:response.status,body:await response.json()};};
  assert.equal((await request()).status,401);
  assert.equal((await request({Cookie:"fh_session="+token})).status,403);
  assert.equal((await request({Cookie:"fh_session="+token,Authorization:"Bearer admin-fixture"})).status,403);
  assert.equal((await request({Authorization:"Bearer finance-fixture"})).status,403);
  assert.equal((await request({Authorization:"Bearer disabled-fixture"})).status,401);
  const own=await request({Authorization:"Bearer admin-fixture"});
  assert.equal(own.status,200,JSON.stringify(own.body));assert.equal(own.body.success,true);
  assert.deepEqual(own.body.data,{total:1008,identified:1004,unknown:4,countries:[
    {country:"TG",name:"Togo",count:1001},{country:"CA",name:"Canada",count:1},{country:"US",name:"États-Unis",count:1},{country:"FR",name:"France",count:1}
  ],discovery:{answered:3,unanswered:1005,sources:[{source:"facebook",name:"Facebook",count:2},{source:"tiktok",name:"TikTok",count:1}]}});
  assert.ok(!JSON.stringify(own.body).includes("never exposed"));
  assert.ok(!JSON.stringify(own.body).includes("+22890123456"));assert.ok(!JSON.stringify(own.body).includes(member.id));assert.ok(!JSON.stringify(own.body).includes(member.email));
  await p.rateLimitCounter.update({where:{key:"read-admin-country-stats:"+admin.id},data:{count:5,resetAt:date}});
  assert.equal((await request({Authorization:"Bearer admin-fixture"})).status,429);
  assert.equal(await p.user.count(),1010);
  console.log("PASS: actual country route, 1000+ paginated synthetic accounts, aggregate only, demo/anonymized excluded, denied member/stale admin/finance/disabled, persistent rate limit, private headers");
 }finally{await p.$disconnect();await db.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
