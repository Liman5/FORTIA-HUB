import {r2KeyFromValue,isOwnedTemporaryEntity} from "./storageKeyPolicy";
// New private attachments must use a path authorized by the upload endpoint.
// Existing legacy reference may be preserved unchanged, never copied between records.
export function allowsPrivateAttachment(value:unknown,folder:"product-files"|"kyc-documents",actorId:string,resourceId?:string|null,previous?:unknown):boolean {
 const raw=String(value??"").trim();
 if(!raw||raw==="#")return true;
 if(previous!==undefined&&raw===String(previous??"").trim())return true;
 const key=r2KeyFromValue(raw);
 if(!key||key!==raw)return false;
 const [namespace,entity]=key.split("/");
 return namespace===folder && (!!resourceId&&entity===resourceId||isOwnedTemporaryEntity(entity,actorId));
}
// External product delivery links are deliberately supported by the existing UI.
// They are not treated as private R2 object references.
export function allowsProductDelivery(value:unknown,actorId:string,resourceId?:string|null,previous?:unknown):boolean {
 if(allowsPrivateAttachment(value,"product-files",actorId,resourceId,previous))return true;
 try {
  const url=new URL(String(value??"").trim());
  if(url.protocol!=="https:"||url.username||url.password)return false;
  if(/(?:^|\/)product-files(?:\/|$)|(?:^|\/)kyc-documents(?:\/|$)|(?:^|\/)course-media(?:\/|$)|(?:^|\/)certificates(?:\/|$)/i.test(decodeURIComponent(url.pathname)))return false;
  if(/(?:r2\.cloudflarestorage\.com|r2\.dev)$/i.test(url.hostname)||url.searchParams.has("X-Amz-Signature"))return false;
  return true;
 }catch{return false;}
}
