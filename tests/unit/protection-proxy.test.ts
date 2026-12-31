import {test} from "node:test";
import assert from "node:assert/strict";
import {NextRequest} from "next/server";
import {SignJWT} from "jose";
import {proxy,config} from "../../proxy";
import {safeAuthDestination} from "../../app/login/authDestination";
const origin="https://fortia.invalid";
const secret="fortia-test-only-1234567890123456789012";
const paths=[
 ["/formation-accompagnee/e-123","/formation-accompagnee/e-123"],
 ["/assistance?c=case_123&next=https://evil.invalid","/assistance?c=case_123"],
 ["/assistance?enrollmentId=e-123&dispute=1","/assistance?enrollmentId=e-123&dispute=1"],
 ["/assistance?c=https%3A%2F%2Fevil.invalid&dispute=2","/assistance"],
 ["/instructor/protection?courseId=c-123&other=bad","/instructor/protection?courseId=c-123"]
] as const;
test("protection private routes require a valid session and retain only safe dossier parameters",async()=>{
 const old=process.env.JWT_SECRET;process.env.JWT_SECRET=secret;
 try{
 for(const [url,expected] of paths){
   const response=await proxy(new NextRequest(origin+url));
   assert.equal(response.status,307);
   const location=new URL(response.headers.get("location")!);
   assert.equal(location.pathname,"/login");assert.equal(location.origin,origin);
   assert.equal(location.searchParams.get("next"),expected);
   assert.equal(safeAuthDestination(location.searchParams.get("next")),expected);
   assert.equal(location.searchParams.size,1);
 }
 const token=await new SignJWT({}).setProtectedHeader({alg:"HS256"}).setExpirationTime("3m").sign(new TextEncoder().encode(secret));
 const expired=await new SignJWT({}).setProtectedHeader({alg:"HS256"}).setExpirationTime("0s").sign(new TextEncoder().encode(secret));
 for(const [url] of paths){
   assert.equal((await proxy(new NextRequest(origin+url,{headers:{cookie:"fh_session="+token}}))).status,200);
   assert.equal((await proxy(new NextRequest(origin+url,{headers:{cookie:"fh_session="+expired}}))).status,307);
 }
 for(const route of ["/formation-accompagnee/:path*","/assistance/:path*","/instructor/protection/:path*"])assert.ok(config.matcher.includes(route));
 assert.ok(!config.matcher.some(s=>s.startsWith("/admin/")));
 }finally{if(old===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=old;}
});
