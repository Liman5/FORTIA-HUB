import type {CartItem} from "@/lib/types";
export type Right={resourceType:string;resourceId:string;status:string;startsAt:Date;expiresAt:Date|null};
export function activeRight(row:Right,at=new Date()){
 return row.status==="active" && row.startsAt<=at && (!row.expiresAt||row.expiresAt>at)
}
// A revoked or expired grant overrides historical enrollment and profile caches.
export function ownership(courses:string[],products:string[],rows:Right[],now=new Date()){
 const courseIds=new Set(courses),productIds=new Set(products);
 for(const row of rows){
  const set=row.resourceType==="course"?courseIds:productIds;
  if(activeRight(row,now)) set.add(row.resourceId);else set.delete(row.resourceId)
 }
 return {enrolledCourseIds:[...courseIds],purchasedProductIds:[...productIds]}
}
export function reconcileCart(items:CartItem[],owned:{enrolledCourseIds:string[];purchasedProductIds:string[]}){
 const courses=new Set(owned.enrolledCourseIds),products=new Set(owned.purchasedProductIds);
 const next=items.filter(i=>i.type==="course"?!courses.has(i.id):i.type==="product"?!products.has(i.id):true);
 return next.length===items.length?items:next
}
