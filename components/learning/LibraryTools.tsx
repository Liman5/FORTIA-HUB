"use client";
import {useEffect,useState} from "react";
import {listOffline,deleteLessonOffline,loadOfflineVideoUrl,type LoadedOfflineVideo} from "@/lib/services/offlineVideo";
import {weight} from "@/lib/data/studio";
import {Playback,PdfReader} from "./Readers";
import s from "./Studio.module.css";
export function LibraryTools({owner,mode,change}:{owner:string;mode:string;change:(mode:string)=>void}){
 const [items,set]=useState<Awaited<ReturnType<typeof listOffline>>>([]),[current,play]=useState<LoadedOfflineVideo&{key:string;started:number}>(),[msg,report]=useState("");
 useEffect(()=>{if(owner)listOffline(owner).then(set).catch(()=>report("Stockage local indisponible."))},[owner,mode]);
 useEffect(()=>()=>current?.revoke(),[current]);
 return <div className={s.studio}><div className={s.row}>{["En cours","Archives","Hors connexion"].map(t=><button key={t} aria-pressed={mode===t} onClick={()=>{play(undefined);change(t)}}>{t}</button>)}</div>
 {mode==="Hors connexion"&&<><small>{weight(items.reduce((n,r)=>n+r.size,0))} sur cet appareil · Autorisation de 48 h</small>{msg&&<p>{msg}</p>}{items.filter(r=>r.userId===owner).map(r=>{
 const reader={src:current?.url||"",name:r.title||"Support",storage:"fortia_learn_last:"+owner+":"+r.courseId+":"+r.lessonId,error:()=>report("Support illisible."),finish:(position:number,total:number)=>{try{localStorage.setItem("fortia_learn_last:"+owner+":"+r.courseId+":pending:"+r.lessonId,JSON.stringify({position,total,elapsed:(Date.now()-(current?.started||Date.now()))/1000}))}catch{report("Synchronisation impossible.")}}};
 return <article key={r.key}><strong>{r.courseTitle} · {r.title||"Leçon"}</strong><small>{weight(r.received??r.size)} / {weight(r.size)} · {r.received!==undefined&&r.received<r.size?"Interrompu":Date.now()-r.savedAt>172800000?"Expirée":"Enregistrée"}</small>
 {current?.key===r.key&&(r.contentType.includes("pdf")?<PdfReader {...reader}/>:<Playback {...reader} audio={r.contentType.startsWith("audio")} cover=""/>)}
 {r.received!==undefined&&r.received<r.size?<a href={"/course/"+r.courseId+"/learn?lesson="+r.lessonId+"#offline"}>Reprendre</a>:<button onClick={async()=>{try{const v=await loadOfflineVideoUrl(owner,r.courseId,r.lessonId,r.videoProtected?prompt("Code de la formation")||"":undefined);if(v)play({...v,key:r.key,started:Date.now()})}catch(e){report((e as Error).message)}}}>Lire</button>}
 <button onClick={async()=>{await deleteLessonOffline(owner,r.courseId,r.lessonId);play(undefined);set(items.filter(x=>x.key!==r.key))}}>Supprimer la copie locale</button></article>})}</>}
 </div>
}
export function CourseActions({id,owner,title,href,archived,changed}:{id:string;owner:string;title:string;href:string;archived:boolean;changed:(state:string)=>void}){
 async function update(state:string){
 if(state==="hidden"&&(!confirm("Voulez-vous supprimer définitivement cette formation de votre bibliothèque ? La carte disparaîtra. Vos droits, votre progression et vos reçus seront conservés.")||prompt("Saisissez le titre exact · "+title)!==title))return;
 try{const r=await fetch("/api/academy/library",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({owner,course:id,state,title})});if(!r.ok)throw Error();changed(state)}catch{alert("Modification non enregistrée. Réessayez en ligne.")}
 }
 return <details className={s.studio}><summary>Actions</summary><a href={href}>Continuer</a><a href={href+"#offline"}>Enregistrer hors connexion</a><button onClick={()=>update(archived?"active":"archive")}>{archived?"Restaurer":"Archiver"}</button><button onClick={async()=>{if(confirm("Retirer les copies de cet appareil ?"))for(const r of await listOffline(owner,id))await deleteLessonOffline(owner,id,r.lessonId)}}>Supprimer les copies locales</button><button onClick={()=>update("hidden")}>Supprimer de ma bibliothèque</button></details>
}
