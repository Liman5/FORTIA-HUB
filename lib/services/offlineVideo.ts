"use client";

// FORTIA HUB — Vidéos de formation hors-ligne CHIFFRÉES
// Fichier stocké dans IndexedDB chiffré AES-GCM. Si le formateur a protégé la
// leçon (videoProtected), la clé dérive du CODE SECRET divulgué (hash vérifié) ;
// sinon la clé dérive du compte apprenant. Jamais de vidéo en clair sur disque.

const DB_NAME = "fortia-offline-videos";
const DB_VERSION = 2;
const STORE_NAME = "lessons";

export interface OfflineVideoRecord {chunks?:number;received?:number;source?:string;title?:string;courseTitle?:string;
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

export interface OfflineVideoInput {signal?:AbortSignal;title?:string;courseTitle?:string;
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
  if (!input.videoUrl) throw new Error("Vidéo introuvable");

  if (input.videoProtected) {
    if (!input.code || input.code.trim().length < 4) {
      throw new Error("Cette vidéo est protégée : saisissez le code secret fourni par le formateur.");
    }
    if (input.videoCodeHash) {
      const hash = await hashSecret(input.code.trim());
      if (hash.toLowerCase() !== input.videoCodeHash.toLowerCase()) {
        throw new Error(
          "Code secret incorrect. Vérifiez auprès du formateur (il peut le divulguer dans la description)."
        );
      }
    }
  }

  const secret = input.videoProtected ? input.code!.trim() : accountSecret(input.userId);
  const db=await openDatabase();
 const id=buildKey(input.userId,input.courseId,input.lessonId);
 const path=new URL(input.videoUrl).pathname;
 const previous=await idbRequest<OfflineVideoRecord|undefined>(db.transaction(STORE_NAME).objectStore(STORE_NAME).get(id));
 let rec=previous?.source===path&&previous.videoProtected===input.videoProtected&&previous.received!==undefined&&previous.received<previous.size?previous:undefined;
 const response=await fetch(input.videoUrl,{signal:input.signal,headers:rec?.received?{Range:"bytes="+rec.received+"-"}:{}});
 if(!response.ok||!response.body)throw Error("Téléchargement indisponible.");
 if(response.status!==206)rec=undefined;
 if(response.status===206&&!rec)throw Error("Réponse partielle non attendue.");
 const total=Number(response.headers.get("Content-Length"))+(rec?.received||0);
 if(!Number.isSafeInteger(total)||total<=0||rec&&total!==rec.size)throw Error("Taille non vérifiable. Retirez la copie puis réessayez.");
 const available=await navigator.storage?.estimate?.();
 if(available?.quota&&total-(rec?.received||0)>available.quota-(available.usage||0))throw Error("Stockage local insuffisant.");
 if(!rec){
 if(previous)await deleteLessonOffline(input.userId,input.courseId,input.lessonId);
 rec={key:id,source:path,userId:input.userId,courseId:input.courseId,lessonId:input.lessonId,title:input.title,courseTitle:input.courseTitle,videoUrl:"",contentType:response.headers.get("Content-Type")||"video/mp4",videoProtected:input.videoProtected,salt:bytesToB64(crypto.getRandomValues(new Uint8Array(16))),iv:"",data:new ArrayBuffer(0),size:total,savedAt:Date.now(),chunks:0,received:0}
 }
 const key=await deriveKey(secret,b64ToBytes(rec.salt));
 const reader=response.body.getReader();
 let pending:Uint8Array<ArrayBuffer>[]=[];let bytes=0;
 try{
 while(true){
 input.signal?.throwIfAborted();const part=await reader.read();input.signal?.throwIfAborted();
 if(part.value){const copy=new Uint8Array(part.value);pending.push(copy);bytes+=copy.byteLength}
 if(bytes>=2097152||bytes&&part.done){
 input.signal?.throwIfAborted();const index=rec.chunks||0,iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:new TextEncoder().encode(id+":"+index)},key,await new Blob(pending).arrayBuffer());
 input.signal?.throwIfAborted();rec.chunks=index+1;rec.received=(rec.received||0)+bytes;rec.savedAt=Date.now();
 if(rec.received>total)throw Error("Taille incohérente.");
 const tx=db.transaction([STORE_NAME,"chunks"],"readwrite");
 tx.objectStore("chunks").put({iv,encrypted},[id,index]);tx.objectStore(STORE_NAME).put(rec);
 await new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error)});
 pending=[];bytes=0;input.onProgress?.(Math.round(rec.received*100/total))
 }
 if(part.done)break;
 }
 }finally{if(input.signal?.aborted)await reader.cancel().catch(()=>{});reader.releaseLock()}
 if(rec.received!==total)throw Error("Transfert interrompu. Relancez pour reprendre.");
 input.onProgress?.(100);
  return true;
}

export async function isLessonOffline(userId: string, courseId: string, lessonId: string): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false;
  const db = await openDatabase().catch(() => null);
  if (!db) return false;
  const rec = await idbRequest(
    db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(buildKey(userId, courseId, lessonId))
  ).catch(() => null);
  return !!rec&&(!rec.chunks||rec.received===rec.size);
}

export interface LoadedOfflineVideo {
  url: string;
  revoke: () => void;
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
  const db = await openDatabase().catch(() => null);
  if (!db) return null;
  const rec = (await idbRequest(
    db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(buildKey(userId, courseId, lessonId))
  ).catch(() => null)) as OfflineVideoRecord | null;
  if (!rec) return null;
  if(Date.now()-rec.savedAt>48*3600000)throw Error("Autorisation locale expirée. Retirez cette copie et renouvelez-la en ligne.");

  const secret = rec.videoProtected ? code || "" : accountSecret(rec.userId);
  const key = await deriveKey(secret, b64ToBytes(rec.salt));
 if(rec.chunks){
 if(rec.received!==rec.size)throw Error("Transfert incomplet. Reprenez depuis la leçon.");
 const chunks:ArrayBuffer[]=[];
 for(let i=0;i<rec.chunks;i++){
 const part=await idbRequest(db.transaction("chunks").objectStore("chunks").get([rec.key,i]));
 try{chunks.push(await crypto.subtle.decrypt({name:"AES-GCM",iv:part.iv,additionalData:new TextEncoder().encode(rec.key+":"+i)},key,part.encrypted))}catch{throw Error("Code incorrect ou copie endommagée.")}
 }
 const url=URL.createObjectURL(new Blob(chunks,{type:rec.contentType}));return {url,revoke:()=>URL.revokeObjectURL(url)}
 }
 let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(rec.iv) }, key, rec.data);
  } catch {
    throw new Error("Impossible de déchiffrer : code secret incorrect ou vidéo corrompue.");
  }

  const blob = new Blob([plain], { type: rec.contentType || "video/mp4" });
  const url = URL.createObjectURL(blob);
  return { url, revoke: () => URL.revokeObjectURL(url) };
}

export async function deleteLessonOffline(userId: string, courseId: string, lessonId: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDatabase().catch(() => null);
  if (!db) return;
  const tx = db.transaction([STORE_NAME,"chunks"], "readwrite");
 const id=buildKey(userId,courseId,lessonId);tx.objectStore("chunks").delete(IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]));
  await idbRequest(tx.objectStore(STORE_NAME).delete(buildKey(userId, courseId, lessonId)));
}


export async function listOffline(owner:string,course?:string){
 const db=await openDatabase();
 const index=db.transaction(STORE_NAME,"readonly").objectStore(STORE_NAME).index("userId");
 return new Promise<Omit<OfflineVideoRecord,"data">[]>((resolve,reject)=>{
 const rows:Omit<OfflineVideoRecord,"data">[]=[];
 const request=index.openCursor(IDBKeyRange.only(owner));
 request.onsuccess=()=>{const cursor=request.result;if(!cursor){resolve(rows);return}
 const {data,...row}=cursor.value as OfflineVideoRecord;if(!course||course===row.courseId)rows.push(row);cursor.continue()};
 request.onerror=()=>reject(request.error)
 })
}
