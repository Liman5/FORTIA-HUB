"use client";
import { activeOfflineOwner, assertOfflineOwner, OFFLINE_TTL_MS, verifiedOfflineOwner } from "./offlineSession";
import { captureOfflineCover, offlineId, offlineText } from "./offlineSnapshots";
import { downloadMime } from "./offlineVideo";

const MAX_BYTES=32*1024*1024;
const MAX_TOTAL=160*1024*1024;
let pending:Promise<IDBDatabase>|undefined;
type ProductMeta={id:string;title:string;fileName:string;cover?:string;productId:string;fileId:string;contentType:string;size:number};
type Entry={owner:string;id:string;key:CryptoKey;iv:Uint8Array<ArrayBuffer>;cipher:ArrayBuffer;savedAt:number;size:number;dataIv:Uint8Array<ArrayBuffer>};
export type LocalProduct=Omit<ProductMeta,"productId"|"fileId">&{expiresAt:number};
function database(){return pending??=new Promise<IDBDatabase>((resolve,reject)=>{const req=indexedDB.open("fortia-offline-products-v1",1);req.onupgradeneeded=()=>{const db=req.result;db.createObjectStore("meta",{keyPath:["owner","id"]}).createIndex("owner","owner");db.createObjectStore("bytes");};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error("Stockage occupé."));});}
const auth=(owner:string,id:string,at:number,part:string)=>new TextEncoder().encode(JSON.stringify([owner,id,at,part]));
function req<T>(request:IDBRequest<T>){return new Promise<T>((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}
function finish(tx:IDBTransaction){return new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);});}
async function signed(owner:string,productId:string,fileId:string){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
 let response:Response;try{response=await fetch("/api/products/offline",{method:"POST",credentials:"same-origin",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({productId,fileId})});}finally{clearTimeout(timer);}
 if(!response.ok)throw Error("Accès au fichier non autorisé.");
 const json=await response.json();if(json.success!==true||json.owner!==owner||json.productId!==productId||json.fileId!==fileId||typeof json.url!=="string"||!["pdf","audio","video"].includes(json.kind))throw Error("Accès au fichier non autorisé.");
 const url=new URL(json.url);if(url.protocol!=="https:"||url.username||url.password)throw Error("Source indisponible.");
 return {url:url.href,kind:String(json.kind),title:offlineText(json.title),fileName:offlineText(json.fileName),cover:offlineText(json.cover,1000)};
}
function fresh(row:Entry){return Number.isSafeInteger(row.savedAt)&&row.savedAt>0&&row.savedAt<=Date.now()&&Date.now()-row.savedAt<=OFFLINE_TTL_MS;}
async function decode(row:Entry,owner:string):Promise<ProductMeta>{
 if(row.owner!==owner||!fresh(row))throw Error("Autorisation locale expirée.");
 assertOfflineOwner(owner);const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:row.iv,additionalData:auth(owner,row.id,row.savedAt,"meta")},row.key,row.cipher);assertOfflineOwner(owner);
 const item=JSON.parse(new TextDecoder().decode(plain)) as ProductMeta;
 if(item.id!==row.id||item.size!==row.size)throw Error("Copie locale invalide.");
 return item;
}
export async function saveProductOffline(input:{owner:string;productId:string;fileId:string}){
 const {owner}=input,id=offlineId(input.productId)+":"+offlineId(input.fileId);
 if(id.startsWith(":")||id.endsWith(":"))throw Error("Fichier introuvable.");
 await verifiedOfflineOwner(owner,true);const grant=await signed(owner,input.productId,input.fileId);assertOfflineOwner(owner);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),180000);
 let file:ArrayBuffer,contentType:string;
 try{
 const res=await fetch(grant.url,{credentials:"omit",cache:"no-store",signal:controller.signal});if(!res.ok||!res.body)throw Error("Téléchargement indisponible.");
 contentType=downloadMime(res.headers.get("content-type"),grant.kind);
 const size=Number(res.headers.get("content-length"));if(size>MAX_BYTES)throw Error("Le fichier dépasse 32 Mo.");
 const reader=res.body.getReader(),chunks:Uint8Array<ArrayBuffer>[]=[];let total=0;
 try{while(true){assertOfflineOwner(owner);const part=await reader.read();if(part.done)break;total+=part.value.byteLength;if(total>MAX_BYTES)throw Error("Le fichier dépasse 32 Mo.");chunks.push(new Uint8Array(part.value));}}finally{await reader.cancel().catch(()=>{});}
 if(!total||size>0&&total!==size)throw Error("Transfert incomplet.");
 file=await new Blob(chunks).arrayBuffer();
 }finally{clearTimeout(timer);}
 assertOfflineOwner(owner);
 const db=await database(),all=await req<Entry[]>(db.transaction("meta").objectStore("meta").index("owner").getAll(owner));
 if(all.filter(r=>r.id!==id&&fresh(r)).reduce((n,r)=>n+r.size,0)+file.byteLength>MAX_TOTAL)throw Error("Espace local des produits plein. Retirez une ancienne copie.");
 const cover=await captureOfflineCover(grant.cover),savedAt=Date.now(),key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]),iv=crypto.getRandomValues(new Uint8Array(12)),dataIv=crypto.getRandomValues(new Uint8Array(12));
 const item:ProductMeta={id,title:grant.title,fileName:grant.fileName,productId:input.productId,fileId:input.fileId,contentType,size:file.byteLength,cover};
 const [cipher,data]=await Promise.all([crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:auth(owner,id,savedAt,"meta")},key,new TextEncoder().encode(JSON.stringify(item))),crypto.subtle.encrypt({name:"AES-GCM",iv:dataIv,additionalData:auth(owner,id,savedAt,"file")},key,file)]);
 assertOfflineOwner(owner);const tx=db.transaction(["meta","bytes"],"readwrite"),done=finish(tx);for(const row of all)if(row.id!==id&&!fresh(row)){tx.objectStore("meta").delete([owner,row.id]);tx.objectStore("bytes").delete([owner,row.id]);}tx.objectStore("meta").put({owner,id,key,iv,cipher,savedAt,size:item.size,dataIv} satisfies Entry);tx.objectStore("bytes").put(data,[owner,id]);await done;assertOfflineOwner(owner);
}
export async function listOfflineProducts(owner:string):Promise<LocalProduct[]>{
 assertOfflineOwner(owner);const db=await database(),rows=await req<Entry[]>(db.transaction("meta").objectStore("meta").index("owner").getAll(owner)),products:LocalProduct[]=[];
 for(const row of rows)try{const {productId:_,fileId:__,...item}=await decode(row,owner);products.push({...item,expiresAt:row.savedAt+OFFLINE_TTL_MS});}catch{}
 assertOfflineOwner(owner);return products;
}
export async function loadOfflineProduct(owner:string,id:string){
 await verifiedOfflineOwner(owner,true);const db=await database(),row=await req<Entry|undefined>(db.transaction("meta").objectStore("meta").get([owner,id]));
 if(!row)throw Error("Copie introuvable.");
 const item=await decode(row,owner);
 // A real HTTP refusal wins; a transport failure may use the unexpired verified loan.
 if(navigator.onLine){try{await signed(owner,item.productId,item.fileId);}catch(e){if(!(e instanceof TypeError)&&!(e instanceof DOMException&&e.name==="AbortError"))throw e;}}
 const encrypted=await req<ArrayBuffer|undefined>(db.transaction("bytes").objectStore("bytes").get([owner,id]));
 if(!encrypted)throw Error("Fichier local introuvable.");
 const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:row.dataIv,additionalData:auth(owner,id,row.savedAt,"file")},row.key,encrypted);
 if(plain.byteLength!==row.size||!fresh(row)||activeOfflineOwner()!==owner)throw Error("Copie locale expirée ou invalide.");
 const url=URL.createObjectURL(new Blob([plain],{type:downloadMime(item.contentType)}));
 return {url,revoke:()=>URL.revokeObjectURL(url),expiresAt:row.savedAt+OFFLINE_TTL_MS};
}
export async function deleteOfflineProduct(owner:string,id:string){
 assertOfflineOwner(owner);const db=await database();assertOfflineOwner(owner);const tx=db.transaction(["meta","bytes"],"readwrite"),done=finish(tx);tx.objectStore("meta").delete([owner,id]);tx.objectStore("bytes").delete([owner,id]);await done;
}
