const {PGlite}=require("@electric-sql/pglite"),{PrismaPGlite}=require("pglite-prisma-adapter"),from=require("module").createRequire(process.cwd()+"/package.json"),{PrismaClient}=from("@prisma/client"),assert=require("node:assert/strict");
(async()=>{
  delete process.env.DATABASE_URL;delete process.env.DATABASE_POOL_URL;
  const db=new PGlite();
  const sql=require("child_process").execFileSync(process.execPath,["node_modules/prisma/build/index.js","migrate","diff","--from-empty","--to-schema","prisma/schema.prisma","--script"],{encoding:"utf8"});
  assert.ok(sql.includes("-- CreateSchema"));await db.exec(sql.slice(sql.indexOf("-- CreateSchema")));
  const p=global.prisma=new PrismaClient({adapter:new PrismaPGlite(db)});
  try{
    assert.equal(from("./lib/prisma").prisma,p);
    let admin=null;
    const mock=(id,exports)=>{const f=from.resolve(id);require.cache[f]={id:f,loaded:true,exports}};
    mock("./lib/server/requireAdmin.ts",{requireAdmin:async()=>admin,isSuperAdminRole:r=>r==="superadmin"});
    mock("./lib/server/rateLimits.ts",{enforceRateLimit:async()=>{}});
    const {NextRequest}=from("next/server");
    const route=from('./app/api/professional/finance-review/route.ts');
    assert.equal(typeof route.POST,'undefined');
    const {GET}=route;
    const owner=await p.user.create({data:{email:"owner1@example.invalid",passwordHash:"invalid",name:"Owner 1"}});
    const other=await p.user.create({data:{email:"owner2@example.invalid",passwordHash:"invalid",name:"Owner 2"}});
    const unrelated=await p.user.create({data:{email:"unrelated@example.invalid",passwordHash:"invalid",name:"Unrelated"}});
    const p1=await p.store.create({data:{name:"Fictitious existing",slug:"fictional",ownerName:"Test",ownerEmail:owner.email,vendorId:owner.id,status:"active",totalRevenueUsd:60}});
    await p.store.create({data:{name:"Other fictional",slug:"other-fictional",ownerName:"Other",ownerEmail:other.email,vendorId:other.id,status:"active",totalRevenueUsd:20}});
    await p.paymentTransaction.create({data:{provider:"saspay",providerRef:"lab-existing",transactionRef:"lab-existing",status:"Valide",currency:"USD",amountMinor:6000,amountUsd:60,gatewayResponse:{mode:"sandbox"}}});
    await p.paymentTransaction.create({data:{provider:"sandbox",providerRef:"lab-proven",transactionRef:"lab-proven",status:"Valide",currency:"USD",amountMinor:1000,amountUsd:10,gatewayResponse:{mode:"sandbox"}}});
    const stable=async()=>({store:Number((await p.store.findUnique({where:{id:p1.id}})).totalRevenueUsd),payments:await p.paymentTransaction.count(),orders:await p.marketplaceOrder.count(),refunds:await p.refund.count(),payouts:await p.payoutRequest.count()});
    const before=await stable();
    const get=()=>GET(new NextRequest('https://localhost/api/professional/finance-review'),{});
    assert.equal((await get()).status,401);
    admin={id:'viewer',role:'admin'};assert.equal((await get()).status,403);
    admin={id:'super',role:'superadmin'};const response=await get();assert.equal(response.status,200);const result=await response.json();assert.equal(result.success,true);assert.equal(result.data.preview.paymentCounts.unclassified,1);assert.equal(result.data.preview.paymentCounts.sandboxConfirmed,1);assert.equal(result.data.preview.unclassifiedRecordedMinorUsd,8000);assert.equal('state' in result.data,false);assert.equal('scope' in result.data,false);assert.equal('events' in result.data,false);assert.deepEqual(await stable(),before);assert.equal(await p.platformConfig.count(),0);
    console.log('Finance review: unauthenticated 401, ordinary admin 403, owner 200, correct classification, no virtual fields or writes.');
  }finally{await p.$disconnect();await db.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
