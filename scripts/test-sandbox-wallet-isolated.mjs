// Isolated pilot payment + wallet route tests: no external providers, no production database.
import assert from "node:assert/strict";
import {randomUUID,createHmac} from "node:crypto";
import {readFileSync,readdirSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {PGLiteSocketServer} from "@electric-sql/pglite-socket";
const db=await PGlite.create(),server=new PGLiteSocketServer({db,port:0,host:"127.0.0.1",maxConnections:1});
let prisma,checks=0; const q=(sql,args=[])=>db.query(sql,args),eq=(a,b,m)=>{assert.deepEqual(a,b,m);checks++;};
try{
 await db.exec("CREATE ROLE anon; CREATE ROLE authenticated;");
 for(const m of readdirSync("prisma/migrations").sort())if(/^\d/.test(m))await db.exec(readFileSync("prisma/migrations/"+m+"/migration.sql","utf8"));
 await server.start(); process.env.DATABASE_URL="postgresql://postgres@"+server.getServerConn()+"/sandbox_test?sslmode=disable";process.env.DATABASE_POOL_URL=process.env.DATABASE_URL; process.env.DATABASE_POOL_MAX="1"; process.env.JWT_SECRET="fixture-only-sandbox-wallet-secret-0123456789";
 for(const k of Object.keys(process.env))if(/^(RESEND_|FIREBASE_|VAPID_|STRIPE_|SASPAY_|PAYSTACK_|FLUTTERWAVE_)/.test(k))delete process.env[k];
 Object.assign(process.env,{NODE_ENV:"production",PAYMENTS_LIVE_ENABLED:"false",PAYMENTS_SANDBOX_ENABLED:"true",PAYMENTS_SANDBOX_ALLOW_PROD:"true",SANDBOX_WEBHOOK_SECRET:"fixture-sandbox-hook-secret-12345678",FORTIA_PROTECTION_PREPROD_ENABLED:"true",FORTIA_PROTECTION_TEST_ALL_USERS:"true"});
 const {NextRequest}=await import("next/server");({prisma}=await import("../lib/prisma.ts"));
 const {signSessionToken}=await import("../lib/services/authSession.ts");
 const {POST:checkout}=await import("../app/api/payments/checkout/route.ts");
 const {GET:providers}=await import("../app/api/payments/providers/route.ts");
 const {GET:wallet,POST:payout}=await import("../app/api/professional/sandbox-wallet/route.ts");
 const {GET:adminWallet,POST:review}=await import("../app/api/admin/sandbox-wallet/route.ts");
 const {internalSandboxRuntimeEnabled}=await import("../lib/modules/payments/internalSandbox.ts");
 const {signSandboxPayload,verifySandboxSignature,sandboxSigningConfigured,internalSandboxDomain}=await import("../lib/modules/payments/sandboxSigning.ts");
 const {sandboxProvider}=await import("../lib/modules/payments/providers/sandbox.ts");
 const {POST:webhook}=await import("../app/api/payments/webhook/[provider]/route.ts");
 const probe="fixture-only-test-payload";
 eq(signSandboxPayload(probe),createHmac("sha256",process.env.SANDBOX_WEBHOOK_SECRET).update(probe).digest("hex"));
 delete process.env.SANDBOX_WEBHOOK_SECRET;
 const expected=createHmac("sha256",createHmac("sha256",process.env.JWT_SECRET).update(internalSandboxDomain).digest()).update(probe).digest("hex");
 eq(signSandboxPayload(probe),expected);eq(verifySandboxSignature(probe,expected),true);eq(verifySandboxSignature(probe+"bad",expected),false);
 const jwt=process.env.JWT_SECRET;process.env.JWT_SECRET="short";eq(sandboxSigningConfigured(),false);eq(sandboxProvider.isConfigured(),false);process.env.JWT_SECRET=jwt;
 process.env.FORTIA_PROTECTION_PREPROD_ENABLED="false";eq(sandboxSigningConfigured(),false);process.env.FORTIA_PROTECTION_PREPROD_ENABLED="true";
 eq((await webhook(new NextRequest("http://localhost/api/payments/webhook/sandbox",{method:"POST",body:probe,headers:{"x-sandbox-signature":expected}}),{params:Promise.resolve({provider:"sandbox"})})).status,403);

 const {effectiveEntitlement}=await import("../lib/modules/payments/entitlements.ts");
 const {refundOrder}=await import("../lib/modules/payments/refunds.ts");
 const control=async enabled=>prisma.platformConfig.upsert({where:{key:"payments:internalSandbox"},create:{key:"payments:internalSandbox",value:{enabled}},update:{value:{enabled}}});
 async function user(label,kyc=false){ const id=randomUUID(),email=label+"@example.invalid";await q("INSERT INTO users(id,email,password_hash,name,account_type,kyc_status) VALUES($1,$2,'synthetic',$3,'buyer',$4::kyc_status)",[id,email,label,kyc?"approuve":"non_soumis"]);if(kyc)await prisma.kycSubmission.create({data:{applicantType:"freelance",applicantId:id,applicantName:label,email,documentType:"CNI",documentNumber:"TEST",status:"Approuve"}});const token=await signSessionToken(id,email);await q("INSERT INTO sessions(user_id,token,expires_at) VALUES($1,$2,now()+interval '2 hours')",[id,token]);return{id,email,token};}
 async function admin(role){const id=randomUUID(),email=role+"@admin.invalid";await q("INSERT INTO admin_users(id,email,password_hash,name,role,updated_at) VALUES($1,$2,'synthetic',$3,$4,now())",[id,email,role,role]);const bearer=await signSessionToken(id,email);await q("INSERT INTO sessions(admin_user_id,token,expires_at) VALUES($1,$2,now()+interval '2 hours')",[id,bearer]);return{id,email,bearer};}
 const buyer=await user("buyer"),seller=await user("seller",true),other=await user("other",true),superadmin=await admin("superadmin"),finance=await admin("financier");
 const req=(actor,path,body)=>new NextRequest("http://localhost"+path,{method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json","User-Agent":"FortiaAndroid/1.0",...(actor?.token?{Cookie:"fh_session="+actor.token}:{}),...(actor?.bearer?{Authorization:"Bearer "+actor.bearer}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 async function call(fn,actor,path,body,status){const res=await fn(req(actor,path,body));const j=await res.json();eq(res.status,status,JSON.stringify(j));return j.data??j;}
 const W="/api/professional/sandbox-wallet",A="/api/admin/sandbox-wallet",C="/api/payments/checkout";
 const store=await prisma.store.create({data:{vendorId:seller.id,ownerName:"seller",ownerEmail:seller.email,name:"fixture store",slug:"fixture-store",status:"active"}});
 const product=await prisma.product.create({data:{vendorId:seller.id,storeId:store.id,title:"fixture PDF",slug:"fixture-pdf",typeLabel:"PDF",price:30,isPublished:true,isApproved:true}});
 const basket={provider:"sandbox",items:[{type:"product",id:product.id}]};
 const usd=w=>w.balances.find(x=>x.currency==="USD");
 eq(await internalSandboxRuntimeEnabled(),false,"missing toggle fail closed"); await control(true); eq(await internalSandboxRuntimeEnabled(),true);
 await call(wallet,null,W,undefined,401);await call(review,finance,A,{action:"attest",paymentId:randomUUID(),reason:"Test fixture only",simulation:true},403);
 await call(checkout,seller,C,basket,403);
 const purchase=await call(checkout,buyer,C,basket,200);eq(purchase.sandbox,true);eq(purchase.status,"paid");
 const payment=await prisma.paymentTransaction.findUniqueOrThrow({where:{id:purchase.paymentId}});eq(payment.status,"Valide");eq(payment.gatewayResponse.internalPilot,true);eq(payment.amountMinor,3000);
 const grant=await prisma.entitlement.findFirstOrThrow({where:{paymentId:payment.id}});eq(grant.source,"internal_sandbox");eq(grant.metadata.internalPilot,true);eq(await effectiveEntitlement(grant),true);
 await call(checkout,buyer,C,basket,409);eq(await prisma.paymentTransaction.count(),1);
 eq(Number((await prisma.store.findUniqueOrThrow({where:{id:store.id}})).totalRevenueUsd),0);
 let available=usd(await call(wallet,seller,W,undefined,200)).available;assert.ok(available>0);checks++;
 eq(usd(await call(wallet,other,W,undefined,200)).available,0);
 const payload={requestId:randomUUID(),currency:"USD",amountMinor:500,destination:"Flooz",simulation:true};
 const first=await call(payout,seller,W,payload,200);eq(first.status,"pending");
 const duplicate=await call(payout,seller,W,payload,200);eq(duplicate.id,first.id);
 await call(payout,seller,W,{...payload,amountMinor:501},409);
 await call(payout,other,W,payload,409);
 eq(usd(await call(wallet,seller,W,undefined,200)).available,available-500);
 const change={action:"review",id:first.id,decision:"simulated_paid",reason:"Simulation fixture",simulation:true};
 await call(review,finance,A,change,403);const done=await call(review,superadmin,A,change,200);eq(done.status,"simulated_paid");
 eq((await call(review,superadmin,A,change,200)).id,first.id);eq(await prisma.payoutRequest.count(),0);
 // A historical unclassified provider payment cannot be withdrawn until attested by a superadmin.
 const now=new Date(),history=await prisma.marketplaceOrder.create({data:{orderNumber:"HIST-TEST",buyerName:"buyer",buyerEmail:buyer.email,buyerUserId:buyer.id,storeId:store.id,storeName:store.name,productId:product.id,productTitle:product.title,amountUsd:30,platformCommissionUsd:3,vendorEarningsUsd:27,status:"Paye",currency:"USD",subtotalMinor:3000,totalMinor:3000,paidAt:now,items:{create:{itemType:"product",resourceId:product.id,title:product.title,unitPriceMinor:3000,quantity:1,totalMinor:3000,metadata:{vendorId:seller.id,storeId:store.id,professionalFeeMinor:300}}}}});
 const histPay=await prisma.paymentTransaction.create({data:{orderId:history.id,userId:buyer.id,provider:"saspay",providerRef:"test-historical",transactionRef:"test-historical",status:"Valide",currency:"USD",amountMinor:3000,amountUsd:30,confirmedAt:now}});
 eq(usd(await call(wallet,seller,W,undefined,200)).available,available-500);
 const candidates=await call(adminWallet,superadmin,A,undefined,200);eq(candidates.candidates.some(c=>c.paymentId===histPay.id),true);
 const attest={action:"attest",paymentId:histPay.id,reason:"Fixture historique attesté uniquement en simulation.",simulation:true};
 eq((await call(review,superadmin,A,attest,200)).attested,true);eq((await call(review,superadmin,A,attest,200)).attested,true);
 eq(usd(await call(wallet,seller,W,undefined,200)).available,available-500+2700);
 const competing=available-500+2700;
 const concurrent=await Promise.all([1,2].map(()=>payout(req(seller,W,{...payload,requestId:randomUUID(),amountMinor:competing}))));
 eq(concurrent.map(x=>x.status).sort(),[200,409],"concurrent requests cannot spend the same balance");
 const reserved=(await Promise.all(concurrent.map(x=>x.json()))).find(x=>x.success).data;
 await call(review,superadmin,A,{action:"review",id:reserved.id,decision:"rejected",reason:"Fixture reserve release",simulation:true},200);
 await assert.rejects(q("UPDATE fortia_sandbox_payment_attestations SET reason='mutated'"));checks++;
 await prisma.paymentTransaction.update({where:{id:histPay.id},data:{gatewayResponse:{fortiaPaymentMode:"live"}}});
 eq(usd(await call(wallet,seller,W,undefined,200)).available,available-500);await call(review,superadmin,A,attest,409);
 await control(false);eq(await internalSandboxRuntimeEnabled(),false);eq((await call(wallet,seller,W,undefined,200)).enabled,false);await call(payout,seller,W,{...payload,requestId:randomUUID()},403);await call(checkout,buyer,C,basket,403);eq(await effectiveEntitlement(grant),false);
 await assert.rejects(refundOrder({orderId:purchase.orderId,paymentId:payment.id,reason:"Fixture",adminId:superadmin.id}),e=>e.status===403);checks++;
 eq(await prisma.refund.count(),0);
  await control(true);process.env.PAYMENTS_LIVE_ENABLED="true";eq(await internalSandboxRuntimeEnabled(),false);eq(sandboxSigningConfigured(),false);eq(await effectiveEntitlement(grant),false);
 console.log("Sandbox isolated:",checks,"checks passed; no real payouts.");
}finally{await prisma?.$disconnect();await server.stop();await db.close();}
