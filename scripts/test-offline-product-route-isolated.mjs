// Actual offline product route with an in-memory PostgreSQL adapter and loopback-only S3.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {randomUUID} from "node:crypto";
import {readdirSync,readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {PGLiteSocketServer} from "@electric-sql/pglite-socket";
import {assertIsolatedTestEnvironment} from "./guard-test-environment.mjs";

const db=await PGlite.create();
const socket=new PGLiteSocketServer({db,port:0,host:"127.0.0.1",maxConnections:2});
const objects=new Set(),storageRequests=[];
const storage=createServer((req,res)=>{
 const path=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
 storageRequests.push({method:req.method,path});
 if(req.method==="HEAD"&&objects.has(path)&&path.startsWith("/fortia-offline-private-fixture/product-files/")){res.writeHead(200,{"Content-Length":"64","Content-Type":"application/pdf",ETag:'"fixture"'});res.end();}
 else {res.writeHead(404);res.end();}
});
let prisma,checks=0;
function eq(actual,expected,label){assert.deepEqual(actual,expected,label);checks++;}
function yes(value,label){assert.ok(value,label);checks++;}
try{
 await db.exec("CREATE ROLE anon; CREATE ROLE authenticated;");
 const migrations=readdirSync("prisma/migrations",{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>x.name).sort();
 for(const name of migrations)await db.exec(readFileSync("prisma/migrations/"+name+"/migration.sql","utf8"));
 await new Promise((resolve,reject)=>storage.listen(0,"127.0.0.1",resolve).once("error",reject));
 await socket.start();
 for(const key of Object.keys(process.env))if(/^(DATABASE_|CLOUDFLARE_|AWS_|RESEND_|FIREBASE_|VAPID_|STRIPE_|SASPAY_|PAYSTACK_|FLUTTERWAVE_|FORTIA_PROTECTION_|PAYMENTS_)/.test(key))delete process.env[key];
 Object.assign(process.env,{NODE_ENV:"test",JWT_SECRET:"fortia-offline-fixture-only-secret-not-for-production",FORTIA_TEST_DB_CONFIRM:"isolated-test",DATABASE_POOL_MAX:"1",DATABASE_URL:"postgresql://postgres@"+socket.getServerConn()+"/fortia_test_offline_products?sslmode=disable",ADMIN_EMAILS:"",PAYMENTS_LIVE_ENABLED:"false",CLOUDFLARE_ACCOUNT_ID:"isolated",CLOUDFLARE_BUCKET_ACCESS_KEY:"fixture",CLOUDFLARE_BUCKET_SECRET_KEY:"fixture",CLOUDFLARE_PRIVATE_BUCKET_ACCESS_KEY:"fixture",CLOUDFLARE_PRIVATE_BUCKET_SECRET_KEY:"fixture",CLOUDFLARE_BUCKET_NAME:"fortia-offline-public-fixture",CLOUDFLARE_PRIVATE_BUCKET_NAME:"fortia-offline-private-fixture",CLOUDFLARE_BUCKET_ENDPOINT:"http://127.0.0.1:"+storage.address().port,CLOUDFLARE_BUCKET_PUBLIC_URL:"http://127.0.0.1/never"});
 assertIsolatedTestEnvironment({http:false});
 const {NextRequest}=await import("next/server");
 ({prisma}=await import("../lib/prisma.ts"));
 const {signSessionToken}=await import("../lib/services/authSession.ts");
 const {POST}=await import("../app/api/products/offline/route.ts");
 const {effectiveEntitlement,isSandboxEntitlement}=await import("../lib/modules/payments/entitlements.ts");
 async function user(name){
  const id=randomUUID(),email=name+"@example.invalid";
  await db.query("INSERT INTO users(id,email,password_hash,name) VALUES($1,$2,'fixture-not-a-password',$3)",[id,email,name]);
  const token=await signSessionToken(id,email);
  await db.query("INSERT INTO sessions(id,user_id,token,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",[randomUUID(),id,token]);
  return {id,email,name,token};
 }
 const seller=await user("seller"),buyer=await user("buyer"),other=await user("other");
 async function product(name,price=30) {
  const id=randomUUID(),fileId=randomUUID(),key="product-files/"+id+"/fixture.pdf";
  await prisma.product.create({data:{id,vendorId:seller.id,title:name,slug:name,typeLabel:"PDF",price,isPublished:true,isApproved:true}});
  await prisma.productFile.create({data:{id:fileId,productId:id,fileName:"fixture.pdf",fileUrl:key,mimeType:"application/pdf"}});
  objects.add("/fortia-offline-private-fixture/"+key);
  return {id,fileId,key,title:name};
 }
 const real=await product("real-product"),free=await product("free-product",0),sandbox=await product("sandbox-product"),expired=await product("expired-product"),otherItem=await product("other-product"),wrongKey=await product("wrong-key-product"),legacy=await product("legacy-product"),legacyOther=await product("legacy-other-product");
 async function grant(p,{source="free",status="active",expiresAt=null,orderId=null,paymentId=null}={}) {
  return prisma.entitlement.create({data:{userId:buyer.id,resourceType:"product",resourceId:p.id,source,status,expiresAt,orderId,paymentId}});
 }
 async function payment(p,provider,mode) {
  const order=await prisma.marketplaceOrder.create({data:{orderNumber:randomUUID(),buyerName:buyer.name,buyerEmail:buyer.email,buyerUserId:buyer.id,storeName:"Fixture",productId:p.id,productTitle:p.title,status:"Paye",amountUsd:30,totalMinor:3000,subtotalMinor:3000}});
  const transaction=await prisma.paymentTransaction.create({data:{orderId:order.id,userId:buyer.id,transactionRef:randomUUID(),provider,status:"Valide",currency:"USD",amountMinor:3000,gatewayResponse:{fortiaPaymentMode:mode}}});
  return {source:"order",orderId:order.id,paymentId:transaction.id};
 }
 const realGrant=await grant(real,await payment(real,"fixture-live","live"));
 await grant(free);const sandboxGrant=await grant(sandbox,await payment(sandbox,"sandbox","sandbox"));
 await grant(expired,{expiresAt:new Date(Date.now()-1000)});
 await grant(wrongKey);await grant(legacy);await grant(legacyOther);const legacyKey="product-files/new-"+seller.id+"-"+randomUUID()+"/fixture.pdf";
 await prisma.productFile.update({where:{id:legacy.fileId},data:{fileUrl:legacyKey}});legacy.key=legacyKey;objects.add("/fortia-offline-private-fixture/"+legacyKey);
 await prisma.productFile.update({where:{id:wrongKey.fileId},data:{fileUrl:real.key}});
 eq(await effectiveEntitlement(realGrant),true,"effective real entitlement");
 eq(await effectiveEntitlement(sandboxGrant),true,"sandbox is otherwise effective with test runtime; route must explicitly reject");
 eq(await isSandboxEntitlement(sandboxGrant),true,"fixture classified sandbox");
 async function call(person,p,status,body={productId:p.id,fileId:p.fileId}){
  const headers={"Content-Type":"application/json"};if(person)headers.Cookie="fh_session="+person.token;
  const response=await POST(new NextRequest("http://localhost:3000/api/products/offline",{method:"POST",headers,body:JSON.stringify(body)}));
  const result=await response.json();
  eq(response.status,status,"route status for "+p.title);
  if(status!==200){yes(!result.url,"denied route discloses no signed URL");return result;}
  yes(response.headers.get("cache-control")?.includes("private")&&response.headers.get("cache-control")?.includes("no-store"),"private no-store");
  eq(result.owner,person.id,"server binds exact owner");
  eq(result.productId,p.id,"exact product");eq(result.fileId,p.fileId,"exact file");
  eq(result.kind,"pdf","passive MIME");
  const signed=new URL(result.url);eq(signed.hostname,"127.0.0.1","fixture signed URL stays loopback");
  eq(decodeURIComponent(signed.pathname),"/fortia-offline-private-fixture/"+p.key,"signed exact private object");
  return result;
 }
 await call(null,real,401);await call(other,real,403,{productId:real.id,fileId:real.fileId,owner:buyer.id});
 await call(seller,real,403);await call(buyer,sandbox,403);await call(buyer,expired,403);
 await call(buyer,real,404,{productId:real.id,fileId:otherItem.fileId});
 await call(buyer,wrongKey,403);
 await prisma.productFile.update({where:{id:wrongKey.fileId},data:{fileUrl:otherItem.key}});await call(buyer,wrongKey,403);
 eq(storageRequests.length,0,"denials never probe R2");
 eq(storageRequests.filter(r=>!r.path.startsWith("/fortia-offline-private-fixture/product-files/")).length,0,"no public storage probes");
 await call(buyer,real,200);await call(buyer,free,200);await call(buyer,legacy,200);
 await prisma.productFile.update({where:{id:legacyOther.fileId},data:{fileUrl:legacyKey}});await call(buyer,legacy,403);await call(buyer,legacyOther,403);
 await prisma.entitlement.update({where:{id:realGrant.id},data:{status:"revoked",revokedAt:new Date()}});
 const before=storageRequests.length;await call(buyer,real,403);await call(buyer,wrongKey,403);eq(storageRequests.length,before,"revoked before R2");
 await prisma.product.update({where:{id:free.id},data:{moderationStatus:"suspended"}});await call(buyer,free,404);
 eq(storageRequests.every(r=>r.method==="HEAD"),true,"no storage mutations or transfer");
 console.log("OFFLINE_PRODUCT_ROUTE PASS:",checks,"checks; actual Next route, Prisma/PGlite and loopback R2. No real accounts, payments, or network.");
}finally{if(prisma)await prisma.$disconnect();await socket.stop().catch(()=>{});await db.close();if(storage.listening)await new Promise(r=>storage.close(r));}
