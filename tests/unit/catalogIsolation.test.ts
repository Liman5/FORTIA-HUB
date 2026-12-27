import test from "node:test";
import assert from "node:assert/strict";
import { visibleProductsWhere,visibleCoursesWhere,publicProductVisibility } from "../../lib/server/ownership";
import { allowsProductDelivery, allowsPrivateAttachment } from "../../lib/data/privateAttachmentPolicy";
import { prisma } from "../../lib/prisma";
import { createProductRecord } from "../../lib/modules/marketplace/products";
test("public visibility excludes drafts, unapproved and suspended records; signed seller scope is owner OR public",()=>{
 assert.deepEqual(visibleProductsWhere(),{isPublished:true,isApproved:true,moderationStatus:"ok"});
 const a=visibleProductsWhere("seller-a","a@example.test"),b=visibleProductsWhere("seller-b","b@example.test");
 assert.deepEqual(a,{OR:[publicProductVisibility,{OR:[{vendorId:"seller-a"},{vendorId:null,store:{is:{OR:[{vendorId:"seller-a"},{vendorId:null,ownerEmail:{equals:"a@example.test",mode:"insensitive"}}]}}}]}]});
 assert(!JSON.stringify(a).includes("seller-b"));assert(!JSON.stringify(b).includes("seller-a"));
 assert.deepEqual(visibleCoursesWhere("seller-a"),{OR:[{isPublished:true,moderationStatus:"ok"},{instructorId:"seller-a"},{instructorId:null,center:{is:{ownerId:"seller-a"}}}]});
 assert.deepEqual(visibleProductsWhere(undefined,undefined,true),{});
});
test("seller cannot issue self approval or promotion, authorized administrator can",async(t)=>{
 const d=prisma.product as any, old=d.create;let input:any;
 d.create=async(x:any)=>{input=x.data;return{id:"new-product"};};
 t.after(()=>{d.create=old});
 await createProductRecord({store:null,vendorId:"a",data:{isApproved:true,isPopular:true}});
 assert.equal(input.isApproved,false);assert.equal(input.isPopular,false);
 await createProductRecord({store:null,isAdmin:true,data:{isApproved:true,isPopular:true}});
 assert.equal(input.isApproved,true);assert.equal(input.isPopular,true);
});
test("different account cannot attach another user's product/KYC private object; own scope and unchanged legacy survive",()=>{
 const suffix="12345678-1234-1234-1234-123456789000";
 const own="product-files/new-seller-a-"+suffix+"/file.pdf",foreign="product-files/new-seller-b-"+suffix+"/file.pdf";
 assert.equal(allowsProductDelivery(own,"seller-a"),true);
 assert.equal(allowsProductDelivery(foreign,"seller-a"),false);
 assert.equal(allowsProductDelivery("product-files/product-b/file.pdf","seller-a","product-a"),false);
 assert.equal(allowsProductDelivery("product-files/product-a/file.pdf","seller-a","product-a"),true);
 assert.equal(allowsProductDelivery("product-files/old/file.pdf","seller-a","product-a","product-files/old/file.pdf"),true);
 assert.equal(allowsProductDelivery("https://example.com/"+foreign,"seller-a"),false);
 assert.equal(allowsProductDelivery("https://drive.google.com/file/d/123/view","seller-a"),true);
 assert.equal(allowsPrivateAttachment("kyc-documents/kyc-seller-b-"+suffix+"/id.pdf","kyc-documents","seller-a"),false);
 assert.equal(allowsPrivateAttachment("kyc-documents/kyc-seller-a-"+suffix+"/id.pdf","kyc-documents","seller-a"),true);
});
