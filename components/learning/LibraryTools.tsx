"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Archive, ArchiveRestore, Download, Ellipsis, FolderX, Play, Trash2, X } from "lucide-react";
import menu from "./CourseActions.module.css";
import { alertAndroidPopup, confirmAndroidPopup, nativeDialogBack } from "../ui/AndroidPopup";
import { listOffline, deleteLessonOffline, loadOfflineVideoUrl, type LoadedOfflineVideo, type OfflineListRecord } from "@/lib/services/offlineVideo";
import { activeOfflineOwner, offlineLeaseState, verifiedOfflineOwner, OFFLINE_LEASE_EVENT } from "@/lib/services/offlineSession";
import { weight } from "@/lib/data/studio";
import { Playback, PdfReader } from "./Readers";
import library from "./LibraryTools.module.css";

export function LibraryTools({owner,mode,change}:{owner:string;mode:string;change:(mode:string)=>void}){
  const [items,set]=useState<OfflineListRecord[]>([]);
  const [current,play]=useState<LoadedOfflineVideo&{key:string;started:number;owner:string}>();
  const [msg,report]=useState("");
  const [busy,busyWith]=useState("");
  const removingRef=useRef(false);
  const popupLifetime=useRef<AbortController|null>(null);
  useEffect(()=>{const c=new AbortController();popupLifetime.current=c;return()=>c.abort();},[owner]);
  useEffect(()=>{
    let live=true;
    const update=()=>{
      if(!owner||activeOfflineOwner()!==owner){set([]);play(undefined);return;}
      void listOffline(owner).then(rows=>{if(live&&activeOfflineOwner()===owner)set(rows);}).catch(()=>{if(live)report("Stockage local indisponible.");});
    };
    update();
    if(owner && navigator.onLine && !activeOfflineOwner() && offlineLeaseState()!=="locked") {
      void verifiedOfflineOwner(owner,true).then(()=>{if(live)update();}).catch(()=>{if(live)report("Vérifiez votre compte en ligne avant de lire vos téléchargements.");});
    }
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
    if(busy||removingRef.current)return;
    removingRef.current=true;busyWith(r.key);
    try{if(!await confirmAndroidPopup({title:"Supprimer la copie locale ?", message:"Supprimer uniquement cette copie sur cet appareil ?", signal:popupLifetime.current?.signal, tone:"danger", confirmLabel:"Supprimer"}))return;
      await deleteLessonOffline(owner,r.courseId,r.lessonId);play(undefined);set(items.filter(x=>x.key!==r.key));}
    catch(e){report((e as Error).message);}finally{removingRef.current=false;busyWith("");}
  };
  const labels={ready:"Enregistrée",partial:"Interrompue",expired:"Expirée",broken:"Indisponible",unverified:"À renouveler en ligne"};
  return <div className={library.scope}><div className={library.modes} role="group" aria-label="Filtrer les formations">{["En cours","Archives","Hors connexion"].map(t=><button type="button" key={t} aria-pressed={mode===t} onClick={()=>{play(undefined);change(t)}}>{t}</button>)}</div>
    {mode==="Hors connexion"&&<div className={library.offline}>
      <a className={library.entry} href="/offline-library.html"><Download size={17} aria-hidden="true" /> Ouvrir le lecteur hors connexion</a>
      <small className={library.muted}>{weight(items.reduce((n,r)=>n+(r.received??r.size),0))} sur cet appareil · Autorisation de 48 h</small>
      {msg&&<p role="status">{msg}</p>}
      {!items.length&&<p>Aucun support local autorisé. Les formations achetées ne sont pas automatiquement téléchargées.</p>}
      {items.filter(r=>r.userId===owner).map(r=>{
        const reader={src:current?.url||"",name:r.title||"Support",storage:"fortia_learn_last:"+owner+":"+r.courseId+":"+r.lessonId,error:()=>report("Support illisible."),finish:(position:number,total:number)=>{if(activeOfflineOwner()!==owner)return;try{localStorage.setItem("fortia_learn_last:"+owner+":"+r.courseId+":pending:"+r.lessonId,JSON.stringify({position,total,elapsed:(Date.now()-(current?.started||Date.now()))/1000}))}catch{report("Synchronisation impossible.")}}};
        return <article className={library.copy} key={r.key}><strong>{r.courseTitle||"Formation"} · {r.title||"Leçon"}</strong><small className={library.muted}>{weight(r.received??r.size)} / {weight(r.size)} · {labels[r.status]}</small>
          {current?.key===r.key&&current.owner===owner&&activeOfflineOwner()===owner&&(r.contentType.includes("pdf")?<PdfReader {...reader}/>:<Playback {...reader} audio={r.contentType.startsWith("audio")} cover=""/>)}
          <div className={library.actions}>{r.status==="partial"?<a href={"/course/"+encodeURIComponent(r.courseId)+"/learn?lesson="+encodeURIComponent(r.lessonId)+"#offline"}>Reprendre en ligne</a>:r.status==="ready"?<button type="button" className={library.primary} disabled={!!busy} onClick={()=>void open(r)}><Play size={16} aria-hidden="true" /> {busy===r.key?"Ouverture…":"Lire"}</button>:<small>Renouvelez cette copie depuis la leçon en ligne.</small>}
          <button type="button" disabled={!!busy} onClick={()=>void remove(r)}>Supprimer la copie locale</button></div>
        </article>;
      })}
    </div>}
  </div>;
}
export function CourseActions({id,owner,title,href,archived,changed}:{id:string;owner:string;title:string;href:string;archived:boolean;changed:(state:string)=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const labelId=useId();
  const [opened,setOpened]=useState(false);
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false);
  const popupLifetime=useRef<AbortController|null>(null);
  useEffect(()=>{const c=new AbortController();popupLifetime.current=c;return()=>c.abort();},[owner,id]);

  function place(){
    const panel=dialog.current,button=trigger.current;
    if(!panel?.open||!button)return;
    const rect=button.getBoundingClientRect(), gap=8, margin=12;
    const viewport=window.visualViewport;
    const x=viewport?.offsetLeft??0,y=viewport?.offsetTop??0;
    const w=viewport?.width??window.innerWidth,h=viewport?.height??window.innerHeight;
    panel.style.maxHeight=Math.max(0,h-2*margin)+"px";
    const width=panel.offsetWidth,height=panel.offsetHeight;
    const left=Math.min(Math.max(rect.right-width,x+margin),Math.max(x+margin,x+w-width-margin));
    const below=rect.bottom+gap,above=rect.top-gap-height;
    const top=below+height<=y+h-margin?below:above>=y+margin?above:Math.max(y+margin,Math.min(below,y+h-height-margin));
    panel.style.left=left+"px";panel.style.top=top+"px";
  }
  function close(){dialog.current?.close();setOpened(false);}
  function show(){
    const panel=dialog.current;
    if(!panel||panel.open||busyRef.current)return;
    panel.showModal();place();setOpened(true);
    panel.querySelector<HTMLElement>("a,button")?.focus();
  }
  useEffect(()=>{
    if(!opened)return;
    const stopBack=dialog.current?nativeDialogBack(dialog.current,close):()=>{};
    window.addEventListener("resize",place);window.visualViewport?.addEventListener("resize",place);
    window.addEventListener("scroll",place,{passive:true});
    return()=>{stopBack();window.removeEventListener("resize",place);window.visualViewport?.removeEventListener("resize",place);window.removeEventListener("scroll",place);};
  },[opened]);

  async function update(state:string){
    close();
    if(busyRef.current)return;
    busyRef.current=true;setBusy(true);
    try{if(state==="hidden"&&!await confirmAndroidPopup({title:"Supprimer de la bibliothèque ?",message:"Voulez-vous supprimer définitivement cette formation de votre bibliothèque ? La carte disparaîtra. Vos droits, votre progression et vos reçus seront conservés.",tone:"danger", confirmLabel:"Supprimer",exactText:title,signal:popupLifetime.current?.signal}))return;
    const r=await fetch("/api/academy/library",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({owner,course:id,state,title})});if(!r.ok)throw Error();changed(state)}catch{await alertAndroidPopup({title:"Modification non enregistrée",message:"Modification non enregistrée. Réessayez en ligne.",signal:popupLifetime.current?.signal,tone:"danger"})}finally{busyRef.current=false;setBusy(false);}
  }
  async function removeLocal(){
    close();if(busyRef.current)return;
    busyRef.current=true;setBusy(true);
    try{if(!await confirmAndroidPopup({title:"Retirer les copies ?",message:"Retirer les copies de cet appareil ?",signal:popupLifetime.current?.signal,tone:"danger",confirmLabel:"Retirer"}))return;for(const r of await listOffline(owner,id))await deleteLessonOffline(owner,id,r.lessonId)}catch(e){await alertAndroidPopup({title:"Action impossible",message:(e as Error).message,signal:popupLifetime.current?.signal,tone:"danger"})}finally{busyRef.current=false;setBusy(false);}
  }
  return <>
    <button type="button" ref={trigger} className={menu.trigger} aria-haspopup="dialog" aria-expanded={opened} aria-label={"Actions : "+title} disabled={busy} onClick={show}><Ellipsis size={19} aria-hidden="true"/> Actions</button>
    <dialog ref={dialog} className={menu.popup} aria-labelledby={labelId} onClose={()=>{setOpened(false);trigger.current?.focus({preventScroll:true});}} onCancel={event=>{event.preventDefault();close();}} onClick={event=>{if(event.target!==dialog.current)return;const bounds=event.currentTarget.getBoundingClientRect();if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)close();}}>
      <div className={menu.header}><strong id={labelId}>Actions</strong><button type="button" className={menu.close} aria-label="Fermer les actions" onClick={close}><X size={18} aria-hidden="true"/></button></div>
      <div className={menu.list}>
        <a href={href} onClick={close}><Play size={18} aria-hidden="true"/> Continuer</a>
        <a href={href+"#offline"} onClick={close}><Download size={18} aria-hidden="true"/> Télécharger une leçon</a>
        <button type="button" onClick={()=>void update(archived?"active":"archive")}>{archived?<ArchiveRestore size={18} aria-hidden="true"/>:<Archive size={18} aria-hidden="true"/>}{archived?"Restaurer":"Archiver"}</button>
      </div>
      <div className={menu.list+" "+menu.danger}>
        <button type="button" onClick={()=>void removeLocal()}><FolderX size={18} aria-hidden="true"/> Supprimer les copies locales</button>
        <button type="button" onClick={()=>void update("hidden")}><Trash2 size={18} aria-hidden="true"/> Supprimer de ma bibliothèque</button>
      </div>
    </dialog>
  </>;
}
