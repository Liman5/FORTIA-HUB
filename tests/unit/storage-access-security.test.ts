import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma";
import { parseStorageKey, canReadPrivateKey, canWriteKey, isFreePublicDeliverable, scopeUploadEntity, type StorageActor } from "../../lib/server/storageAccess";
import { isOwnedTemporaryEntity, r2KeyFromValue } from "../../lib/data/storageKeyPolicy";

const a="10000000-0000-4000-8000-000000000001", b="10000000-0000-4000-8000-000000000002", productId="20000000-0000-4000-8000-000000000001",courseId="30000000-0000-4000-8000-000000000001",centerId="40000000-0000-4000-8000-000000000001",certId="50000000-0000-4000-8000-000000000001";
const actor=(userId:string,more:Partial<StorageActor>={}):StorageActor=>({userId,email:"same@example.invalid",name:"Same Name",accountType:"user",enrolledCourseIds:[],purchasedProductIds:[],isAdmin:false,...more});
function stub(t:import("node:test").TestContext,obj:any,key:string,fn:any){const old=obj[key];obj[key]=fn;t.after(()=>{obj[key]=old});}
const grant=(status="active",expiresAt:Date|null=null)=>({status,startsAt:new Date(Date.now()-86400000),expiresAt});
test("Keys are canonical and temporary uploads are bound to the authenticated account",async()=>{
  for(const key of ["product-files//x/y","product-files/a/../x","product-files/a\\b/file","/product-files/a/f","product-files/a/f?x=1"])assert.equal(parseStorageKey(key),null);
  assert.equal(r2KeyFromValue("https://example.invalid/product-files/a/f.pdf?old=1"),"product-files/a/f.pdf");
  const scoped=scopeUploadEntity(actor(a),"product-files","new-1234");
  assert.ok(isOwnedTemporaryEntity(scoped,a));assert.ok(!isOwnedTemporaryEntity(scoped,b));
  assert.ok(await canWriteKey(actor(a),parseStorageKey("product-files/"+scoped+"/file.pdf")!));
  assert.ok(!await canWriteKey(actor(b),parseStorageKey("product-files/"+scoped+"/file.pdf")!));
  assert.equal(scopeUploadEntity(actor(a),"product-files","other/path"),"");
});
test("Certificate file authorization uses userId, never a matching display name",async t=>{
  stub(t,prisma.certificate,"findUnique",async()=>({userId:a}));
  const key=parseStorageKey("certificates/"+certId+"/certificate.pdf")!;
  assert.ok(await canReadPrivateKey(actor(a),key));
  assert.equal(await canReadPrivateKey(actor(b),key),false);
});
test("Paid deliverable is linked, entitlement bound, expired/revoked refused; only approved free attachment is public",async t=>{
  const key="product-files/"+productId+"/lesson.pdf";
  const p={id:productId,vendorId:b,price:12,isPublished:true,isApproved:true,moderationStatus:"ok",downloadUrl:"#",store:null,files:[{fileUrl:key}]};
  stub(t,prisma.product,"findMany",async()=>[p]);
  let state=grant();
  stub(t,prisma.entitlement,"findUnique",async({where}:any)=>where.userId_resourceType_resourceId.userId===a?state:null);
  assert.ok(await canReadPrivateKey(actor(a),parseStorageKey(key)!));
  assert.ok(!await canReadPrivateKey(actor("third"),parseStorageKey(key)!));
  assert.ok(!await canReadPrivateKey(actor(a),parseStorageKey("product-files/"+productId+"/unlinked.pdf")!));
  state=grant("revoked");assert.ok(!await canReadPrivateKey(actor(a),parseStorageKey(key)!));
  state=grant("active",new Date(Date.now()-1000));assert.ok(!await canReadPrivateKey(actor(a),parseStorageKey(key)!));
  assert.ok(!await isFreePublicDeliverable(key,parseStorageKey(key)!));
  p.price=0;assert.ok(await isFreePublicDeliverable(key,parseStorageKey(key)!));
  p.isApproved=false;assert.ok(!await isFreePublicDeliverable(key,parseStorageKey(key)!));
  p.isApproved=true;p.moderationStatus="suspended";assert.ok(!await canReadPrivateKey(actor(a),parseStorageKey(key)!));
});
test("A shared center media namespace isn't a grant to another course; revoked enrollment doesn't override entitlement",async t=>{
  stub(t,prisma.platformConfig,"findUnique",async()=>null);
  const key="course-media/"+centerId+"/private.pdf";
  const c={id:courseId,title:"Test",categoryLabel:"Test",centerId,instructorId:b,center:{ownerId:b},price:10,isPublished:true,moderationStatus:"ok"};
  stub(t,prisma.courseLesson,"findMany",async()=>[{videoUrl:key,chapter:{course:c}}]);
  let state=grant();stub(t,prisma.entitlement,"findUnique",async()=>state);
  stub(t,prisma.courseEnrollment,"findUnique",async()=>({id:"old"}));
  const p=parseStorageKey(key)!;
  assert.ok(await canReadPrivateKey(actor(a),p));
  assert.ok(!await canReadPrivateKey(actor(a),parseStorageKey("course-media/"+centerId+"/unlinked.pdf")!));
  state=grant("revoked");assert.ok(!await canReadPrivateKey(actor(a),p));
  state=grant("active",new Date(Date.now()-1000));assert.ok(!await canReadPrivateKey(actor(a),p));
  c.moderationStatus="suspended"; state=grant();assert.ok(!await canReadPrivateKey(actor(a),p));
});
test("Storage write respects canonical product owner & admin domain restrictions",async t=>{
  stub(t,prisma.product,"findUnique",async()=>({vendorId:a,store:{vendorId:b,ownerEmail:"same@example.invalid"}}));
  const p=parseStorageKey("product-files/"+productId+"/f.pdf")!;
  assert.ok(await canWriteKey(actor(a),p));assert.ok(!await canWriteKey(actor(b),p));
  assert.ok(!await canWriteKey(actor(a,{isAdmin:true,adminRole:"superviseur"}),p));
  assert.ok(!await canWriteKey(actor(a,{isAdmin:true,adminRole:"financier"}),p));
  assert.ok(!await canWriteKey(actor(a,{isAdmin:true,adminRole:"kyc"}),p));
  assert.ok(await canWriteKey(actor(a,{isAdmin:true,adminRole:"general"}),p));
});
