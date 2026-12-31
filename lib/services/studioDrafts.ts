import {asset,type Media,type Asset,type kinds} from "@/lib/data/studio";
import type {Question} from "@/components/learning/QuizBuilder";
import type {Offer} from "@/components/learning/protection/instructorModel";
import type {Pedagogy} from "@/lib/data/pedagogy";
export type LocalFile=Asset&{file:File}
export type Lesson={id:string;title:string;seconds:number;kind:typeof kinds[number];text:string;local?:LocalFile;existing?:boolean}
export type Chapter={id:string;title:string;lessons:Lesson[]}
export type Draft={id:string;owner:string;center:string;course?:string;modified:number;step:number;title:string;category:string;categoryLabel:string;description:string;fullDescription:string;level:string;objectives:string[];price:string;free:boolean;original?:number;originalXof?:string;cover?:LocalFile;demo?:LocalFile;image:string;removeDemo?:boolean;policy:Pedagogy;chapters:Chapter[];quiz:Question[];protection?:"keep"|"remove"|"set";version?:string;accompaniedOffers?:Offer[];offersDirty?:boolean;savedBaseCourseId?:string;savedBasePublish?:boolean}
export function files(d:Draft){return [d.cover,d.demo,...d.chapters.flatMap(c=>c.lessons.map(l=>l.local))].filter((a):a is LocalFile=>!!a)}
export async function selectMedia(file:File,kind:Media):Promise<LocalFile>{
 let seconds=0;
 if(kind==="demo"&&file.size>30*1048576)throw Error("La démo dépasse 30 Mo.");
 if(["audio","video","demo"].includes(kind)){
 const el=document.createElement(kind==="audio"?"audio":"video"),url=URL.createObjectURL(file);
 try{seconds=await new Promise<number>((resolve,reject)=>{
 const timeout=setTimeout(()=>reject(Error("Métadonnées indisponibles.")),15000);
 el.onloadedmetadata=()=>{clearTimeout(timeout);if(!Number.isFinite(el.duration)||el.duration<=0||kind!=="audio"&&!(el as HTMLVideoElement).videoWidth)reject(Error("Durée ou format illisible."));else resolve(el.duration)};
 el.onerror=()=>{clearTimeout(timeout);reject(Error("Fichier illisible."))};el.preload="metadata";el.src=url
 })}finally{URL.revokeObjectURL(url)}
 }
 if(kind==="demo"&&seconds>30)throw Error("La vidéo dépasse 30 secondes.");
 if(kind==="cover"){const image=await createImageBitmap(file);image.close()}
 const info=asset.safeParse({kind,seconds,size:file.size,mime:file.type,id:crypto.randomUUID()});if(!info.success)throw Error("Format ou taille non autorisé.");return {...info.data,file}
}
function database(){return new Promise<IDBDatabase>((resolve,reject)=>{
 const req=indexedDB.open("fortia-studio-v2",1);req.onupgradeneeded=()=>{const table=req.result.createObjectStore("drafts",{keyPath:["owner","id"]});table.createIndex("owner","owner")};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
})}
async function run<T>(action:(s:IDBObjectStore)=>IDBRequest<T>,write=false){
 const db=await database();
 try{return await new Promise<T>((resolve,reject)=>{const tx=db.transaction("drafts",write?"readwrite":"readonly"),r=action(tx.objectStore("drafts"));tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error)})}finally{db.close()}
}
export const saveDraft=(d:Draft)=>run(s=>s.put({...d,modified:Date.now()}),true);
export const removeDraft=(owner:string,id:string)=>run(s=>s.delete([owner,id]),true);
export const allDrafts=(owner:string)=>run<Draft[]>(s=>s.index("owner").getAll(owner));
export const fetchDraft=(owner:string,id:string)=>run<Draft|undefined>(s=>s.get([owner,id]));
export async function studioRequest(data:unknown){
const response=await fetch("/api/academy/studio",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
const value=await response.json();if(!response.ok||!value.success)throw Error(value.error||"Enregistrement refusé.");return value
}
export function transfer(url:string,item:LocalFile,update:(n:number)=>void){
return new Promise<void>((resolve,reject)=>{const req=new XMLHttpRequest();req.open("PUT",url);req.setRequestHeader("Content-Type",item.mime);req.upload.onprogress=e=>update(e.loaded);
const fail=()=>reject(Error("Échec du transfert de "+item.file.name+". Relancez pour reprendre."));req.onerror=req.onabort=req.ontimeout=fail;req.timeout=1800000;req.onload=()=>req.status>=200&&req.status<300?resolve():fail();req.send(item.file)})
}
