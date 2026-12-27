import test from "node:test";
import assert from "node:assert/strict";
import { ownsCanonicalIdentity, ownedOrdersWhere, ownedStoresWhere, ownedProductsWhere } from "../../lib/server/ownership";
import { canWriteDomain, normalizeAdminRole } from "../../lib/shared/adminRoles";
test("canonical ownership never falls back over an explicit foreign owner", () => {
 const a="seller-a", b="seller-b";
 assert.equal(ownsCanonicalIdentity(a,"same@example.test",b,"same@example.test"),false);
 assert.equal(ownsCanonicalIdentity(a,"different@example.test",a,"a@example.test"),true);
 assert.equal(ownsCanonicalIdentity(null," A@EXAMPLE.TEST ",a,"a@example.test"),true);
 assert.equal(ownsCanonicalIdentity(null,"",a,""),false);
 assert.equal(ownsCanonicalIdentity(null,"a@example.test",null,"a@example.test"),false);
});
test("legacy seller/buyer query fallback requires absent canonical owner",()=>{
 assert.deepEqual(ownedOrdersWhere("a","B@example.test"),{OR:[{buyerUserId:"a"},{buyerUserId:null,buyerEmail:{equals:"b@example.test",mode:"insensitive"}}]});
 assert.deepEqual(ownedStoresWhere("a",""),{OR:[{vendorId:"a"}]});
 assert.deepEqual(ownedProductsWhere("a",""),{OR:[{vendorId:"a"},{vendorId:null,store:{is:{OR:[{vendorId:"a"}]}}}]});
});
test("specialized and unknown admin roles cannot write unrelated domains",()=>{
 assert.equal(normalizeAdminRole("unknown-role"),"superviseur");
 assert.equal(canWriteDomain("unknown-role","content"),false);
 assert.equal(canWriteDomain("financier","kyc"),false);
 assert.equal(canWriteDomain("kyc","finance"),false);
 assert.equal(canWriteDomain("superadmin","finance"),true);
 assert.equal(canWriteDomain("admin","kyc"),true);
});

import { projectKycSubmission } from "../../lib/data/kycProjection";
test("locked KYC groups are absent from transport, hash never reaches client",()=>{
 const raw={id:"test",lockCodeHash:"hash-value",hiddenFields:"identity,contact,files",applicantName:"A",email:"a@example.test",idRectoUrl:"private-key",country:"TG",documentNumber:"DOC"};
 const locked=projectKycSubmission(raw);
 assert.equal(locked.applicantName,"");assert.equal(locked.email,"");assert.equal(locked.idRectoUrl,"");assert.equal(locked.country,"");assert.equal(locked.documentNumber,"DOC");
 assert.equal("lockCodeHash" in locked,false);
 const unlocked=projectKycSubmission(raw,true);
 assert.equal(unlocked.applicantName,"A");assert.equal(unlocked.idRectoUrl,"private-key");assert.equal("lockCodeHash" in unlocked,false);
});
