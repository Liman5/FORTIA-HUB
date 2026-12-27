"use client";
import { useEffect, useState } from "react";
import { listOffline, deleteLessonOffline, loadOfflineVideoUrl, type LoadedOfflineVideo, type OfflineListRecord } from "@/lib/services/offlineVideo";
import { activeOfflineOwner, OFFLINE_LEASE_EVENT } from "@/lib/services/offlineSession";
import { weight } from "@/lib/data/studio";
import { Playback, PdfReader } from "./Readers";
import s from "./Studio.module.css";

export function LibraryTools({owner,mode,change}:{owner:string;mode:string;change:(mode:string)=>void}){
  const [items,set]=useState<OfflineListRecord[]>([]);
  const [current,play]=useState<LoadedOfflineVideo&{key:string;started:number;owner:string}>();
  const [msg,report]=useState("");
  const [busy,busyWith]=useState("");
  useEffect(()=>{
    let live=true;
    const update=()=>{
      if(!owner||activeOfflineOwner()!==owner){set([]);play(undefined);return;}
      void listOffline(owner).then(rows=>{if(live&&activeOfflineOwner()===owner)set(rows);}).catch(()=>{if(live)report("Stockage local indisponible.");});
    };
    update();
    window.addEventListener(OFFLINE_LEASE_EVENT,update);window.addEventListener("storage",update);
    return ()=>{live=false;window.removeEventListener(OFFLINE_LEASE_EVENT,update);window.removeEventListener("storage",update);};
  },[owner,mode]);
  useEffect(()=>()=>current?.revoke(),[current]);
  useEffect(()=>{
    if(!current)return;
    const verify=()=>{if(current.owner!==activeOfflineOwner()||Date.now()>current.expiresAt){play(undefined);report("Reconnectez-vous pour vérifier l'autorisation de cette copie.");}};
    verify();const timer=setInterval(verify,1000);window.addEventListener("storage",verify);window.addEventListener(OFFLINE_LEASE_EVENT,verify);
    return()=>{clearInterval(timer);window.removeEventListener("storage",verify);window.removeEventListener(OFFLINE_LEASE_EVENT,verify);};
  },[current]);
  const open=async(r:OfflineListRecord)=>{
    if(busy||r.status!=="ready")return;busyWith(r.key);report("");
    try {
      const code=r.videoProtected?prompt("Code fourni par le formateur")||"":undefined;
      const v=await loadOfflineVideoUrl(owner,r.courseId,r.lessonId,code);
      if(!v)throw Error("Copie indisponible.");
      if(activeOfflineOwner()!==owner){v.revoke();throw Error("Compte de téléchargement changé.");}
      play({...v,key:r.key,started:Date.now(),owner});
    }catch(e){report((e as Error).message)}finally{busyWith("");}
  };
  const remove=async(r:OfflineListRecord)=>{
    if(busy||!confirm("Supprimer uniquement cette copie sur cet appareil ?"))return;
    try{await deleteLessonOffline(owner,r.courseId,r.lessonId);play(undefined);set(items.filter(x=>x.key!==r.key));}
    catch(e){report((e as Error).message);}
  };
  const labels={ready:"Enregistrée",partial:"Interrompue",expired:"Expirée",broken:"Indisponible",unverified:"À renouveler en ligne"};
  return <div className={s.studio}><div className={s.row}>{["En cours","Archives","Hors connexion"].map(t=><button key={t} aria-pressed={mode===t} onClick={()=>{play(undefined);change(t)}}>{t}</button>)}</div>
    {mode==="Hors connexion"&&<>
      <a href="/offline-library.html">Ouvrir le lecteur de bibliothèque hors connexion</a>
      <small>{weight(items.reduce((n,r)=>n+(r.received??r.size),0))} sur cet appareil · Autorisation de 48 h</small>
      {msg&&<p role="status">{msg}</p>}
      {!items.length&&<p>Aucun support local autorisé. Les formations achetées ne sont pas automatiquement téléchargées.</p>}
      {items.filter(r=>r.userId===owner).map(r=>{
        const reader={src:current?.url||"",name:r.title||"Support",storage:"fortia_learn_last:"+owner+":"+r.courseId+":"+r.lessonId,error:()=>report("Support illisible."),finish:(position:number,total:number)=>{if(activeOfflineOwner()!==owner)return;try{localStorage.setItem("fortia_learn_last:"+owner+":"+r.courseId+":pending:"+r.lessonId,JSON.stringify({position,total,elapsed:(Date.now()-(current?.started||Date.now()))/1000}))}catch{report("Synchronisation impossible.")}}};
        return <article key={r.key}><strong>{r.courseTitle||"Formation"} · {r.title||"Leçon"}</strong><small>{weight(r.received??r.size)} / {weight(r.size)} · {labels[r.status]}</small>
          {current?.key===r.key&&current.owner===owner&&activeOfflineOwner()===owner&&(r.contentType.includes("pdf")?<PdfReader {...reader}/>:<Playback {...reader} audio={r.contentType.startsWith("audio")} cover=""/>)}
          {r.status==="partial"?<a href={"/course/"+encodeURIComponent(r.courseId)+"/learn?lesson="+encodeURIComponent(r.lessonId)+"#offline"}>Reprendre en ligne</a>:r.status==="ready"?<button disabled={!!busy} onClick={()=>void open(r)}>{busy===r.key?"Ouverture…":"Lire"}</button>:<small>Renouvelez cette copie depuis la leçon en ligne.</small>}
          <button disabled={!!busy} onClick={()=>void remove(r)}>Supprimer la copie locale</button>
        </article>;
      })}
    </>}
  </div>;
}
export function CourseActions({id,owner,title,href,archived,changed}:{id:string;owner:string;title:string;href:string;archived:boolean;changed:(state:string)=>void}){
  async function update(state:string){
    if(state==="hidden"&&(!confirm("Voulez-vous supprimer définitivement cette formation de votre bibliothèque ? La carte disparaîtra. Vos droits, votre progression et vos reçus seront conservés.")||prompt("Saisissez le titre exact · "+title)!==title))return;
    try{const r=await fetch("/api/academy/library",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({owner,course:id,state,title})});if(!r.ok)throw Error();changed(state)}catch{alert("Modification non enregistrée. Réessayez en ligne.")}
  }
  return <details className={s.studio}><summary>Actions</summary><a href={href}>Continuer</a><a href={href+"#offline"}>Enregistrer hors connexion</a><button onClick={()=>update(archived?"active":"archive")}>{archived?"Restaurer":"Archiver"}</button><button onClick={async()=>{if(!confirm("Retirer les copies de cet appareil ?"))return;try{for(const r of await listOffline(owner,id))await deleteLessonOffline(owner,id,r.lessonId)}catch(e){alert((e as Error).message)}}}>Supprimer les copies locales</button><button onClick={()=>update("hidden")}>Supprimer de ma bibliothèque</button></details>;
}
