"use client";

// FORTIA HUB — Vidéos de formation hors-ligne CHIFFRÉES
// Fichier stocké dans IndexedDB chiffré AES-GCM. Si le formateur a protégé la
// leçon (videoProtected), la clé dérive du CODE SECRET divulgué (hash vérifié) ;
// sinon la clé dérive du compte apprenant. Jamais de vidéo en clair sur disque.

import { captureOfflineCover, saveOfflineSnapshot } from "./offlineSnapshots";
import { assertOfflineOwner, checkedFetch, OFFLINE_TTL_MS, verifiedOfflineOwner } from "./offlineSession";

const DB_NAME = "fortia-offline-videos";
const DB_VERSION = 2;
const STORE_NAME = "lessons";

export interface OfflineVideoRecord {grantVersion?:number;authorizedAt?:number;chunks?:number;received?:number;source?:string;title?:string;courseTitle?:string;
  key: string;
  userId: string;
  courseId: string;
  lessonId: string;
  videoUrl: string;
  contentType: string;
  videoProtected: boolean;
  salt: string; // base64
  iv: string; // base64
  data: ArrayBuffer; // ciphertext AES-GCM
  size: number;
  savedAt: number;
}

export interface OfflineVideoInput {courseCover?:string;signal?:AbortSignal;title?:string;courseTitle?:string;
  userId: string;
  courseId: string;
  lessonId: string;
  videoUrl: string;
  videoProtected: boolean;
  videoCodeHash?: string;
  /** Code secret saisi par l'apprenant (obligatoire si videoProtected). */
  code?: string;
  onProgress?: (percent: number) => void;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;if(!db.objectStoreNames.contains("chunks"))db.createObjectStore("chunks");
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "key" });
        store.createIndex("userId", "userId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB indisponible"));
  });
  return dbPromise;
}

function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Erreur IndexedDB"));
  });
}

function buildKey(userId: string, courseId: string, lessonId: string): string {
  return `fh_${userId}_${courseId}_${lessonId}`;
}

/** Only recognized passive media types are allowed to become local blob URLs. */
export function downloadMime(value: string | null, kind?: string): string {
  const mime=(value||"").split(";")[0].trim().toLowerCase();
  if(mime==="application/pdf"&&(!kind||kind==="pdf"))return mime;
  if(/^(audio|video)\/[a-z0-9.+-]+$/.test(mime)&&(!kind||mime.startsWith(kind+"/")))return mime;
  if((!mime||mime==="application/octet-stream")&&kind==="pdf")return "application/pdf";
  if((!mime||mime==="application/octet-stream")&&kind==="audio")return "audio/mpeg";
  if((!mime||mime==="application/octet-stream")&&kind==="video")return "video/mp4";
  throw Error("Type de support hors connexion non autorisé.");
}
function recordMatches(rec:OfflineVideoRecord,userId:string,courseId:string,lessonId:string) {
  return !!rec && rec.userId===userId && rec.courseId===courseId && rec.lessonId===lessonId &&
    rec.key===buildKey(userId,courseId,lessonId);
}
export type OfflineRecordStatus="ready"|"partial"|"expired"|"broken"|"unverified";
export function offlineRecordStatus(rec:OfflineVideoRecord, now=Date.now()):OfflineRecordStatus {
  if(!Number.isSafeInteger(rec.size)||rec.size<=0||!Number.isSafeInteger(rec.savedAt)||rec.savedAt<=0||now<rec.savedAt)return "broken";
  try{downloadMime(rec.contentType)}catch{return "broken"}
  if(rec.chunks!==undefined||rec.received!==undefined){
    if(!Number.isSafeInteger(rec.chunks)||!Number.isSafeInteger(rec.received)||(rec.chunks??0)<=0||(rec.received??0)<=0||(rec.received??0)>rec.size)return "broken";
    if(rec.received!==rec.size)return "partial";
  }else if(!(rec.data instanceof ArrayBuffer)||rec.data.byteLength<16)return "broken";
  if(now-rec.savedAt>OFFLINE_TTL_MS)return "expired";
  if(rec.grantVersion!==1||!Number.isSafeInteger(rec.authorizedAt)||!rec.authorizedAt||rec.authorizedAt>rec.savedAt||!rec.source?.startsWith("https://"))return "unverified";
  return "ready";
}
export type OfflineListRecord=Omit<OfflineVideoRecord,"data">&{status:OfflineRecordStatus};

function bytesToB64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary);
}

function b64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Hachage SHA-256 hexadécimal (vérifie le code secret sans le stocker). */
export async function hashSecret(value: string): Promise<string> {
  if (!crypto?.subtle) return "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function accountSecret(userId: string): string {
  return `fortia::offline::${userId}`;
}

async function deriveKey(secret: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 150_000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/**
 * Télécharge la vidéo, la chiffre en local et l'enregistre dans IndexedDB.
 * Jette une Error si le code secret (vidéo protégée) est incorrect.
 */
export async function saveLessonOffline(input: OfflineVideoInput): Promise<boolean> {
  if (typeof indexedDB === "undefined") throw new Error("Stockage local indisponible");
  if (!crypto?.subtle) throw new Error("Chiffrement non supporté par ce navigateur");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(input.lessonId)) throw new Error("Leçon introuvable");

  if (input.videoProtected) {
    if (!input.code || input.code.trim().length < 4) {
      throw new Error("Cette vidéo est protégée : saisissez le code secret fourni par le formateur.");
    }
    // The server checks the stored hash (including salted hashes).
  }

  // The download endpoint is authoritative for each transfer, including a
  // resumed copy. Do not trust old player URLs or client-side purchase flags.
  await verifiedOfflineOwner(input.userId, true);
  const permission = await fetch("/api/academy/lessons/media/" + encodeURIComponent(input.lessonId), {
    method: "POST", credentials: "same-origin", cache: "no-store", signal: input.signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: input.code?.trim() }),
  });
  const grant = await permission.json().catch(() => null);
  if (!permission.ok || grant?.success !== true || grant.offline !== true ||
      grant.owner !== input.userId || grant.courseId !== input.courseId || typeof grant.protected !== "boolean" ||
      !["video","audio","pdf"].includes(grant.kind) || typeof grant.url !== "string") {
    throw Error(typeof grant?.message === "string" ? grant.message : typeof grant?.error === "string" ? grant.error : "Le téléchargement de ce support n’est pas autorisé.");
  }
  if (grant.protected && (!input.code || input.code.trim().length < 4))
    throw Error("Saisissez le code de protection fourni par le formateur.");
  assertOfflineOwner(input.userId);
  const secret = grant.protected ? input.code!.trim() : accountSecret(input.userId);
  const db=await openDatabase();
 const id=buildKey(input.userId,input.courseId,input.lessonId);
 const sourceUrl=new URL(grant.url);
 if(sourceUrl.protocol!=="https:"||sourceUrl.username||sourceUrl.password)throw Error("Adresse de téléchargement non sécurisée.");
 const path=sourceUrl.origin+sourceUrl.pathname;
 const previous=await idbRequest<OfflineVideoRecord|undefined>(db.transaction(STORE_NAME).objectStore(STORE_NAME).get(id));
 const authorizedAt=Date.now();
 let rec=previous?.grantVersion===1&&previous.authorizedAt&&previous.source===path&&previous.videoProtected===grant.protected&&previous.received!==undefined&&previous.received<previous.size?previous:undefined;
 const response=await fetch(grant.url,{signal:input.signal,headers:rec?.received?{Range:"bytes="+rec.received+"-"}:{},cache:"no-store",credentials:"omit"});
 if(!response.ok||!response.body)throw Error("Téléchargement indisponible.");
 if(response.status!==206)rec=undefined;
 if(response.status===206&&!rec)throw Error("Réponse partielle non attendue.");
 if(response.status===206&&rec){
   const range=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get("Content-Range")||"");
   if(!range||Number(range[1])!==rec.received||Number(range[2])!==rec.size-1||Number(range[3])!==rec.size)throw Error("Reprise du transfert non vérifiable. Retirez la copie et réessayez.");
 }
 const total=Number(response.headers.get("Content-Length"))+(rec?.received||0);
 if(!Number.isSafeInteger(total)||total<=0||rec&&total!==rec.size)throw Error("Taille non vérifiable. Retirez la copie puis réessayez.");
 const available=await navigator.storage?.estimate?.();
 if(available?.quota&&total-(rec?.received||0)>available.quota-(available.usage||0))throw Error("Stockage local insuffisant.");
 if(!rec){
 if(previous)await deleteLessonOffline(input.userId,input.courseId,input.lessonId);
 rec={key:id,grantVersion:1,authorizedAt,source:path,userId:input.userId,courseId:input.courseId,lessonId:input.lessonId,title:typeof grant.title==="string"?grant.title:input.title,courseTitle:typeof grant.courseTitle==="string"?grant.courseTitle:input.courseTitle,videoUrl:"",contentType:downloadMime(response.headers.get("Content-Type"),grant.kind),videoProtected:grant.protected,salt:bytesToB64(crypto.getRandomValues(new Uint8Array(16))),iv:"",data:new ArrayBuffer(0),size:total,savedAt:Date.now(),chunks:0,received:0}
 }
 rec.authorizedAt=authorizedAt;
 const key=await deriveKey(secret,b64ToBytes(rec.salt));
 if(rec.chunks&&rec.received){
   const first=await idbRequest(db.transaction("chunks").objectStore("chunks").get([rec.key,0]));
   try{await crypto.subtle.decrypt({name:"AES-GCM",iv:first.iv,additionalData:new TextEncoder().encode(rec.key+":0")},key,first.encrypted)}
   catch{throw Error("Code différent ou copie endommagée. Retirez la copie avant de recommencer.")}
 }
 const reader=response.body.getReader();
 let pending:Uint8Array<ArrayBuffer>[]=[];let bytes=0;
 try{
 while(true){
 assertOfflineOwner(input.userId);input.signal?.throwIfAborted();const part=await reader.read();input.signal?.throwIfAborted();
 if(part.value){const copy=new Uint8Array(part.value);pending.push(copy);bytes+=copy.byteLength}
 if(bytes>=2097152||bytes&&part.done){
 input.signal?.throwIfAborted();const index=rec.chunks||0,iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:new TextEncoder().encode(id+":"+index)},key,await new Blob(pending).arrayBuffer());
 assertOfflineOwner(input.userId);input.signal?.throwIfAborted();rec.chunks=index+1;rec.received=(rec.received||0)+bytes;rec.savedAt=Date.now();
 if(rec.received>total)throw Error("Taille incohérente.");
 const tx=db.transaction([STORE_NAME,"chunks"],"readwrite");
 tx.objectStore("chunks").put({iv,encrypted},[id,index]);tx.objectStore(STORE_NAME).put(rec);
 await new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error)});
 pending=[];bytes=0;input.onProgress?.(Math.round(rec.received*100/total))
 }
 if(part.done)break;
 }
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 if(rec.received!==total)throw Error("Transfert interrompu. Relancez pour reprendre.");
 // Report success only after committed encrypted bytes and their record can be read back.
 assertOfflineOwner(input.userId);
 const persisted=await idbRequest<OfflineVideoRecord|undefined>(db.transaction(STORE_NAME).objectStore(STORE_NAME).get(id));
 if(!persisted||!recordMatches(persisted,input.userId,input.courseId,input.lessonId)||offlineRecordStatus(persisted)!=="ready")throw Error("Impossible de vérifier la copie locale.");
 const sourceCover=typeof grant.cover==="string"?grant.cover:input.courseCover;
 if(sourceCover){const cover=await captureOfflineCover(sourceCover);if(cover)await saveOfflineSnapshot(input.userId,"cover:"+input.courseId,{cover});}
 input.onProgress?.(100);
  return true;
}

export async function isLessonOffline(userId: string, courseId: string, lessonId: string): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false;
  try { assertOfflineOwner(userId); } catch { return false; }
  const db = await openDatabase().catch(() => null);
  if (!db) return false;
  const rec = await idbRequest(
    db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(buildKey(userId, courseId, lessonId))
  ).catch(() => null);
  return !!rec && recordMatches(rec, userId, courseId, lessonId) && offlineRecordStatus(rec) === "ready";
}

export interface LoadedOfflineVideo {
  url: string;
  revoke: () => void;
  expiresAt: number;
}

/**
 * Charge une vidéo hors-ligne : déchiffre en mémoire et retourne une URL blob locale.
 * @param code Code secret à fournir si la vidéo est protégée par le formateur.
 */
export async function loadOfflineVideoUrl(
  userId: string,
  courseId: string,
  lessonId: string,
  code?: string
): Promise<LoadedOfflineVideo | null> {
  if (typeof indexedDB === "undefined") return null;
  await verifiedOfflineOwner(userId, true);
  const db = await openDatabase().catch(() => null);
  if (!db) return null;
  const rec = (await idbRequest(
    db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(buildKey(userId, courseId, lessonId))
  ).catch(() => null)) as OfflineVideoRecord | null;
  if (!rec || !recordMatches(rec,userId,courseId,lessonId)) return null;
  const status=offlineRecordStatus(rec);
  if(status==="expired")throw Error("Autorisation locale expirée. Retirez cette copie et renouvelez-la en ligne.");
  if(status==="unverified")throw Error("Ancienne copie non vérifiable. Renouvelez le téléchargement en ligne.");
  if(status!=="ready")throw Error("Transfert incomplet ou copie endommagée.");
  // A live denial or disabled offline policy wins over the local loan.
  if(typeof navigator!=="undefined" && navigator.onLine){
    let response:Response|undefined;
    try {response=await checkedFetch("/api/academy/lessons/media/"+encodeURIComponent(lessonId))}catch{/* no connection */}
    if(response){
      const grant=response.ok?await response.json().catch(()=>null):null;
      if(!response.ok||grant?.success!==true||grant.offline!==true||grant.owner!==userId||grant.courseId!==courseId||
         typeof grant.protected!=="boolean"||grant.protected&&!rec.videoProtected)
        throw Error("Autorisation hors connexion retirée pour cette leçon.");
    }
  }
  assertOfflineOwner(userId);
  const contentType=downloadMime(rec.contentType);

  const secret = rec.videoProtected ? code || "" : accountSecret(rec.userId);
  const key = await deriveKey(secret, b64ToBytes(rec.salt));
 if(rec.chunks){
 if(rec.received!==rec.size)throw Error("Transfert incomplet. Reprenez depuis la leçon.");
 const chunks:ArrayBuffer[]=[];
 for(let i=0;i<rec.chunks;i++){
 assertOfflineOwner(userId);
 const part=await idbRequest(db.transaction("chunks").objectStore("chunks").get([rec.key,i]));
 try{chunks.push(await crypto.subtle.decrypt({name:"AES-GCM",iv:part.iv,additionalData:new TextEncoder().encode(rec.key+":"+i)},key,part.encrypted))}catch{throw Error("Code incorrect ou copie endommagée.")}
 }
 assertOfflineOwner(userId);if(offlineRecordStatus(rec)!=="ready")throw Error("Autorisation locale expirée.");
 if(chunks.reduce((n,c)=>n+c.byteLength,0)!==rec.size)throw Error("Taille de la copie incorrecte.");
 const url=URL.createObjectURL(new Blob(chunks,{type:contentType}));return {url,revoke:()=>URL.revokeObjectURL(url),expiresAt:rec.savedAt+OFFLINE_TTL_MS}
 }
 let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(rec.iv) }, key, rec.data);
  } catch {
    throw new Error("Impossible de déchiffrer : code secret incorrect ou vidéo corrompue.");
  }

  assertOfflineOwner(userId);if(offlineRecordStatus(rec)!=="ready")throw Error("Autorisation locale expirée.");
  if(plain.byteLength!==rec.size)throw Error("Taille de la copie incorrecte.");
  const blob = new Blob([plain], { type: contentType });
  const url = URL.createObjectURL(blob);
  return { url, revoke: () => URL.revokeObjectURL(url), expiresAt: rec.savedAt+OFFLINE_TTL_MS };
}

export async function deleteLessonOffline(userId: string, courseId: string, lessonId: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  assertOfflineOwner(userId);
  const db = await openDatabase().catch(() => null);
  if (!db) return;
  const tx = db.transaction([STORE_NAME,"chunks"], "readwrite");
 const id=buildKey(userId,courseId,lessonId);tx.objectStore("chunks").delete(IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]));
  await idbRequest(tx.objectStore(STORE_NAME).delete(buildKey(userId, courseId, lessonId)));
}


export async function listOffline(owner:string,course?:string){
 assertOfflineOwner(owner);
 const db=await openDatabase();
 const index=db.transaction(STORE_NAME,"readonly").objectStore(STORE_NAME).index("userId");
 return new Promise<OfflineListRecord[]>((resolve,reject)=>{
 const rows:OfflineListRecord[]=[];
 const request=index.openCursor(IDBKeyRange.only(owner));
 request.onsuccess=()=>{const cursor=request.result;if(!cursor){try{assertOfflineOwner(owner);resolve(rows)}catch(e){reject(e)}return}
 const full=cursor.value as OfflineVideoRecord;const {data,...row}=full;if(row.userId===owner&&recordMatches(full,owner,row.courseId,row.lessonId)&&(!course||course===row.courseId))rows.push({...row,status:offlineRecordStatus(full)});cursor.continue()};
 request.onerror=()=>reject(request.error)
 })
}
