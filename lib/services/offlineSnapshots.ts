"use client";
import { activeOfflineOwner, assertOfflineOwner, OFFLINE_TTL_MS } from "./offlineSession";

/** Only explicitly projected fields enter this encrypted, owner-scoped cache.
 * Never cache session tokens, private URLs, KYC, admin data or raw API responses.
 * Same-origin compromise is outside the protection of any browser cache. */
const DB = "fortia-offline-snapshots-v1";
const MAX = 384 * 1024;
type Entry = { owner: string; scope: string; savedAt: number; key: CryptoKey; iv: Uint8Array<ArrayBuffer>; cipher: ArrayBuffer };
let pending: Promise<IDBDatabase> | undefined;
function database() {
  if (!pending) pending = new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open(DB,1);
    req.onupgradeneeded=()=>req.result.createObjectStore("entries",{keyPath:["owner","scope"]});
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    req.onblocked=()=>reject(Error("Stockage local occupé"));
  });
  return pending;
}
const aad=(owner:string,scope:string,savedAt:number)=>new TextEncoder().encode(JSON.stringify([owner,scope,savedAt]));
const validScope=(scope:string)=>/^[a-zA-Z0-9:_-]{1,180}$/.test(scope);
export const offlineText=(value:unknown,max=240)=>typeof value==="string"?value.slice(0,max):"";
export const offlineId=(value:unknown)=>typeof value==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(value)?value:"";
export async function saveOfflineSnapshot(owner:string,scope:string,value:unknown):Promise<boolean>{
  try {
    if(!validScope(scope))return false;assertOfflineOwner(owner);
    const data=new TextEncoder().encode(JSON.stringify(value));if(data.byteLength>MAX)return false;
    const savedAt=Date.now(),iv=crypto.getRandomValues(new Uint8Array(12));
    const key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
    const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad(owner,scope,savedAt)},key,data);
    const db=await database();assertOfflineOwner(owner);
    await new Promise<void>((resolve,reject)=>{const tx=db.transaction("entries","readwrite");tx.objectStore("entries").put({owner,scope,savedAt,key,iv,cipher} satisfies Entry);tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);});
    return activeOfflineOwner()===owner;
  } catch{return false;}
}
export async function readOfflineSnapshot<T>(owner:string,scope:string):Promise<{data:T;savedAt:number}|null>{
  try{
    if(!validScope(scope))return null;assertOfflineOwner(owner);
    const db=await database();
    const row=await new Promise<Entry|null>((resolve,reject)=>{const req=db.transaction("entries").objectStore("entries").get([owner,scope]);req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error);});
    if(!row||row.owner!==owner||row.scope!==scope||!Number.isSafeInteger(row.savedAt)||row.savedAt>Date.now()||Date.now()-row.savedAt>OFFLINE_TTL_MS)return null;
    const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:row.iv,additionalData:aad(owner,scope,row.savedAt)},row.key,row.cipher);
    assertOfflineOwner(owner);if(Date.now()-row.savedAt>OFFLINE_TTL_MS)return null;
    return {data:JSON.parse(new TextDecoder().decode(plain)) as T,savedAt:row.savedAt};
  }catch{return null;}
}
export async function removeOfflineSnapshot(owner:string,scope:string){
  try{assertOfflineOwner(owner);const db=await database();assertOfflineOwner(owner);
    await new Promise<void>((resolve,reject)=>{const tx=db.transaction("entries","readwrite");tx.objectStore("entries").delete([owner,scope]);tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);});}catch{}
}
export type LocalProfile = {name:string; accountType:string};
export type LocalReceipt = {orderNumber:string;paidAt:string;currency:string;totalMinor:number;titles:string[];providerLabel:string};
export type LocalConversation = {id:string;name:string;preview:string;date:string};
export type LocalMessage = {id:string;body:string;mine:boolean;date:string;attachment:string};
export async function captureOfflineCover(source:unknown):Promise<string|undefined>{
  if(typeof source!=="string"||!source)return;
  try{
    const url=new URL(source,location.origin);
    if(url.protocol!=="https:" && url.origin!==location.origin)return;
    if(url.username||url.password)return;
    const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),4000);
    try{
      const response=await fetch(url,{credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",signal:controller.signal});
      if(!response.ok||!["image/jpeg","image/png","image/webp","image/avif"].includes((response.headers.get("content-type")||"").split(";")[0]))return;
      const reader=response.body?.getReader();if(!reader)return;const chunks:Uint8Array<ArrayBuffer>[]=[];let sum=0;
      try{while(true){const part=await reader.read();if(part.done)break;sum+=part.value.byteLength;if(sum>2*1024*1024)return;chunks.push(new Uint8Array(part.value));}}finally{await reader.cancel().catch(()=>{});}
      const bitmap=await createImageBitmap(new Blob(chunks));
      try{const scale=Math.min(1,360/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext("2d");if(!ctx)return;ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);const data=canvas.toDataURL("image/jpeg",.75);return data.length<150000?data:undefined;}finally{bitmap.close();}
    } finally {clearTimeout(timer);}
  }catch{return;}
}
