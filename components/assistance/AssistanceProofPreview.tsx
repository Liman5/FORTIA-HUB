"use client";
import {useEffect,useRef,useState,type KeyboardEvent} from "react";
import {ChevronLeft,ChevronRight,Download,FileText,X} from "lucide-react";
import type {PDFDocumentProxy,RenderTask} from "pdfjs-dist";
import styles from "./FortiaAssistance.module.css";

export type EvidencePreview={name:string;mime:string;bytes:Uint8Array;caseId:string};
export function AssistanceProofPreview({proof,onClose}:{proof:EvidencePreview;onClose:()=>void}){
  const [imageUrl,setImageUrl]=useState("");
  const [pdf,setPdf]=useState<PDFDocumentProxy|null>(null);
  const [page,setPage]=useState(1);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(true);
  const canvas=useRef<HTMLCanvasElement|null>(null);
  const dialog=useRef<HTMLElement|null>(null);
  const saveUrl=useRef("");
  const isPdf=proof.mime==="application/pdf";
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null;
    dialog.current?.querySelector<HTMLElement>("button")?.focus();
    return()=>{if(saveUrl.current)URL.revokeObjectURL(saveUrl.current);if(previous?.isConnected)previous.focus()};
  },[]);
  useEffect(()=>{
    const escape=(event:globalThis.KeyboardEvent)=>{
      if(event.key==="Escape"){event.preventDefault();onClose();}
    };
    window.addEventListener("keydown",escape);
    return()=>window.removeEventListener("keydown",escape);
  },[onClose]);
  useEffect(()=>{
    if(!isPdf){
      const url=URL.createObjectURL(new Blob([new Uint8Array(proof.bytes)],{type:proof.mime}));
      setImageUrl(url);setBusy(false);
      return()=>URL.revokeObjectURL(url);
    }
    let cancelled=false;
    let destroy:()=>void=()=>{};
    import("pdfjs-dist").then(async module=>{
      if(cancelled)return;
      module.GlobalWorkerOptions.workerSrc=new URL("pdfjs-dist/build/pdf.worker.min.mjs",import.meta.url).toString();
      // Never instantiate an HTML iframe/plugin viewer, XFA form, annotation/link UI,
      // or document JavaScript. Render pixels only from privately fetched bytes.
      const task=module.getDocument({data:new Uint8Array(proof.bytes),isEvalSupported:false,enableXfa:false,disableFontFace:true,useSystemFonts:false,stopAtErrors:true,maxImageSize:16_000_000});
      destroy=()=>{void task.destroy().catch(()=>{})};
      const doc=await task.promise;
      if(!cancelled){setPdf(doc);setPage(1)}
    }).catch(()=>{if(!cancelled){setError("Impossible de prévisualiser ce PDF.");setBusy(false)}});
    return()=>{cancelled=true;destroy()};
  },[proof,isPdf]);
  useEffect(()=>{
    if(!pdf)return;
    let cancelled=false,task:RenderTask|null=null;
    setBusy(true);setError("");
    pdf.getPage(page).then(async source=>{
      if(cancelled||!canvas.current)return;
      const base=source.getViewport({scale:1});
      if(!Number.isFinite(base.width)||!Number.isFinite(base.height)||base.width<=0||base.height<=0)throw Error("Invalid page");
      const viewport=source.getViewport({scale:Math.min(2,1400/base.width,1800/base.height)});
      const target=canvas.current;
      target.width=Math.max(1,Math.floor(viewport.width));target.height=Math.max(1,Math.floor(viewport.height));
      task=source.render({canvas:target,viewport});
      await task.promise;
      if(!cancelled)setBusy(false);
    }).catch(()=>{if(!cancelled){setError("Cette page PDF ne peut pas être affichée.");setBusy(false)}});
    return()=>{cancelled=true;task?.cancel()};
  },[pdf,page]);
  function keyboard(event:KeyboardEvent<HTMLElement>){
    if(event.key!=="Tab")return;
    const items=Array.from(dialog.current?.querySelectorAll<HTMLElement>("button:not([disabled])")||[]);
    const first=items[0],last=items.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
  }
  function save(){
    // A download is optional; the in-app viewer works without a native download handler.
    if(saveUrl.current)URL.revokeObjectURL(saveUrl.current);
    const url=URL.createObjectURL(new Blob([new Uint8Array(proof.bytes)],{type:"application/octet-stream"}));
    saveUrl.current=url;
    const a=document.createElement("a");a.href=url;a.download=proof.name;document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>{if(saveUrl.current===url){URL.revokeObjectURL(url);saveUrl.current=""}},15_000);
  }
  return <div className={styles.overlay}>
    <section role="dialog" aria-modal="true" aria-labelledby="assistance-evidence-title" ref={dialog} onKeyDown={keyboard} className={styles.dialog+" "+styles.proofDialog}>
      <div className={styles.listTitle}><h2 id="assistance-evidence-title"><FileText size={19}/> Justificatif privé</h2><button className={styles.iconButton} type="button" aria-label="Fermer le justificatif" onClick={onClose}><X size={20}/></button></div>
      <p className={styles.muted}>{proof.name}</p>
      {error&&<p className={styles.error} role="alert">{error}</p>}
      {busy&&<p className={styles.muted} role="status">Chargement du justificatif…</p>}
      <div className={styles.proofFrame}>
        {isPdf?<canvas ref={canvas} aria-label={"Page "+page+" du justificatif PDF"} hidden={busy||!!error}/>:imageUrl&&!error&&<img src={imageUrl} alt="Justificatif transmis dans le dossier d'assistance" onError={()=>{setError("Impossible de prévisualiser cette image.");setBusy(false)}}/>}
      </div>
      {isPdf&&pdf&&<div className={styles.proofNav}><button type="button" className={styles.secondary} aria-label="Page précédente" disabled={page<=1||busy} onClick={()=>setPage(p=>p-1)}><ChevronLeft size={18}/></button><span>{page} / {pdf.numPages}</span><button type="button" className={styles.secondary} aria-label="Page suivante" disabled={page>=pdf.numPages||busy} onClick={()=>setPage(p=>p+1)}><ChevronRight size={18}/></button></div>}
      <div className={styles.dialogBtns}><button type="button" className={styles.secondary} onClick={onClose}>Fermer</button><button type="button" className={styles.primary} onClick={save}><Download size={18}/> Enregistrer le fichier</button></div>
      <p className={styles.privacy}>Conservez les justificatifs uniquement lorsque cela est nécessaire.</p>
    </section>
  </div>;
}

