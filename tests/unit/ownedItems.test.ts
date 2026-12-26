import test from "node:test";
import assert from "node:assert/strict";
import {ownership,reconcileCart} from "../../lib/data/ownedItems";
import type {CartItem} from "../../lib/types";
const items=[{type:"course",id:"a"},{type:"product",id:"b"},{type:"service",id:"c"},{type:"course",id:"d"}] as CartItem[];
const grant={resourceType:"course",resourceId:"a",status:"active",startsAt:new Date(0),expiresAt:null};
test("paid rights remove only matching lines, including replay",()=>{
 const access=ownership([],[],[grant,{...grant,resourceType:"product",resourceId:"b"}]);
 const rest=reconcileCart(items,access);
 assert.deepEqual(rest,items.slice(2));assert.equal(reconcileCart(rest,access),rest)
});
test("pending, cancelled or failed orders without grants preserve the cart",()=>{
 assert.equal(reconcileCart(items,ownership([],[],[])),items)
});
test("expired and revoked grants take precedence over enrollment caches",()=>{
 assert.deepEqual(ownership(["a","d"],[],[{...grant,status:"revoked"},{...grant,resourceId:"d",expiresAt:new Date(1)}]).enrolledCourseIds,[])
});