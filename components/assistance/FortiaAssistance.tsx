"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, CircleHelp, FileText, Headphones, LockKeyhole, MessageSquare, Paperclip, Plus, RefreshCw, Send, ShieldCheck, UserPlus, X } from "lucide-react";
import {
  ASSISTANCE_CATEGORIES,ASSISTANCE_ROLE_LABELS,isAssistanceId,isAssistanceMime,MAX_ASSISTANCE_ATTACHMENT,
  type AssistanceCategory,type AssistanceCase,type AssistanceEntry,
} from "@/lib/shared/fortiaAssistance";
import styles from "./FortiaAssistance.module.css";
import {AssistanceProofPreview,type EvidencePreview} from "./AssistanceProofPreview";

type CaseList={cases:AssistanceCase[];hasMore:boolean;writable:boolean};
type Thread={case:AssistanceCase;entries:AssistanceEntry[];hasMore:boolean};
type Filter = "all" | "open" | "closed";
class ApiError extends Error { constructor(message:string,public status:number){super(message)} }
function errorText(e:unknown){return e instanceof Error?e.message:"Une erreur est survenue. Réessayez.";}
function formatDate(value:string){const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString("fr-FR",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}):"";}
function query(staff:boolean,params:Record<string,string>={}){const q=new URLSearchParams(params);if(staff)q.set("staff","1");return q.size?"?"+q.toString():"";}
function adminHeaders(staff:boolean):Record<string,string>{
  if(!staff)return {};
  try{const token=localStorage.getItem("fortia_admin_token");return token?{Authorization:"Bearer "+token}:{};}catch{return {};}
}
async function api<T>(staff:boolean,path:string,options:RequestInit={}):Promise<T>{
  const headers={...adminHeaders(staff),...(options.body&&typeof options.body==="string"?{"Content-Type":"application/json"}:{}),...options.headers};
  const response=await fetch(path,{...options,headers,credentials:"same-origin",cache:"no-store"});
  const result=await response.json().catch(()=>null) as {success?:boolean;data?:T;error?:string}|null;
  if(!response.ok||!result?.success)throw new ApiError(result?.error||"Service momentanément indisponible.",response.status);
  return result.data as T;
}
function jsonBody(value:Record<string,unknown>){return {method:"POST",body:JSON.stringify(value)};}
function requestFor(ref:{current:{signature:string;id:string}|null},signature:string){
  if(ref.current?.signature!==signature)ref.current={signature,id:crypto.randomUUID()};
  return ref.current.id;
}
function uniqueEntries(...groups:AssistanceEntry[][]){
  return [...new Map(groups.flat().map(entry=>[entry.id,entry])).values()].sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
}

export function FortiaAssistance({staff=false}:{staff?:boolean}){
  const router=useRouter();
  const params=useSearchParams();
  const base=staff?"/admin/assistance":"/assistance";
  const rawCase=params.get("c"), rawEnrollment=params.get("enrollmentId");
  const activeId=isAssistanceId(rawCase)?rawCase.toLowerCase():"";
  const enrollmentId=!staff&&isAssistanceId(rawEnrollment)?rawEnrollment.toLowerCase():"";
  const disputeRequested=!!enrollmentId&&params.get("dispute")==="1";
  const [list,setList]=useState<CaseList|null>(null);
  const [listPage,setListPage]=useState(0);
  const [filter,setFilter]=useState<Filter>("all");
  const [listError,setListError]=useState("");
  const [listLoading,setListLoading]=useState(false);
  const [thread,setThread]=useState<Thread|null>(null);
  const [threadError,setThreadError]=useState("");
  const [threadLoading,setThreadLoading]=useState(false);
  const [olderPage,setOlderPage]=useState(0);
  const [olderLoading,setOlderLoading]=useState(false);
  const [newCaseOpen,setNewCaseOpen]=useState(!!enrollmentId);
  const [category,setCategory]=useState<AssistanceCategory>(disputeRequested?"dispute":enrollmentId?"training":"other");
  const [subject,setSubject]=useState(disputeRequested?"Litige de formation":"");
  const [firstMessage,setFirstMessage]=useState("");
  const [newError,setNewError]=useState("");
  const [creating,setCreating]=useState(false);
  const [body,setBody]=useState("");
  const [kind,setKind]=useState<"message"|"evidence">("message");
  const [shared,setShared]=useState(false);
  const [file,setFile]=useState<File|null>(null);
  const [sendError,setSendError]=useState("");
  const [sending,setSending]=useState(false);
  const [actionBusy,setActionBusy]=useState(false);
  const [closureOpen,setClosureOpen]=useState(false);
  const [closureReason,setClosureReason]=useState("");
  const [downloadBusy,setDownloadBusy]=useState("");
  const [preview,setPreview]=useState<EvidencePreview|null>(null);
  const [showInvite,setShowInvite]=useState(false);
  const newRequest=useRef<{signature:string;id:string}|null>(null),sendRequest=useRef<{signature:string;id:string}|null>(null);
  const threadLoadGeneration=useRef(0);
  const proofGeneration=useRef(0);
  const listLoadGeneration=useRef(0);
  const fileInput=useRef<HTMLInputElement|null>(null);
  const dialogRef=useRef<HTMLElement|null>(null);
  const scrollRef=useRef<HTMLDivElement|null>(null);
  const autoScroll=useRef(true);
  const current=thread?.case.id===activeId?thread:null;

  const selectCase=useCallback((id:string)=>{router.push(base+"?c="+encodeURIComponent(id));},[router,base]);
  const loadList=useCallback(async(page=0,append=false,quiet=false)=>{
    const generation=++listLoadGeneration.current;
    if(!quiet)setListLoading(true);
    try{
      const data=await api<CaseList>(staff,"/api/assistance/cases"+query(staff,{page:String(page),status:filter}));
      if(generation!==listLoadGeneration.current)return;
      setList(old=>append&&old?{...data,cases:[...new Map([...old.cases,...data.cases].map(c=>[c.id,c])).values()]}:data);
      setListPage(page);setListError("");
    }catch(error){
      if(generation!==listLoadGeneration.current)return;
      if(error instanceof ApiError&&(error.status===401||error.status===403)){setList(null);setThread(null);proofGeneration.current++;setPreview(null);}
      if(!quiet||error instanceof ApiError&&(error.status===401||error.status===403))setListError(errorText(error));
    }finally{if(generation===listLoadGeneration.current)setListLoading(false);}
  },[staff,filter]);

  const loadThread=useCallback(async(id:string,page=0,quiet=false,preserveOlder=false)=>{
    if(!id)return;
    const generation=++threadLoadGeneration.current;
    if(!quiet){if(page===0)setThreadLoading(true);else setOlderLoading(true);}
    try{
      const data=await api<Thread>(staff,"/api/assistance/cases/"+id+query(staff,{page:String(page)}));
      if(generation!==threadLoadGeneration.current)return;
      if(!quiet)autoScroll.current=page===0;
      setThread(old=>{
        if((page>0||preserveOlder)&&old?.case.id===id){
          // Only append older history when role and share scope haven't changed.
          if(old.case.role!==data.case.role||old.case.invited!==data.case.invited)return data;
          return {...data,entries:uniqueEntries(old.entries,data.entries),hasMore:page>0?data.hasMore:old.hasMore};
        }
        return data;
      });
      if(page>0)setOlderPage(page);
      else if(!preserveOlder)setOlderPage(0);
      setThreadError("");
    }catch(error){
      if(generation!==threadLoadGeneration.current)return;
      if(!quiet||error instanceof ApiError&&[401,403,404].includes(error.status)){setThread(null);proofGeneration.current++;setPreview(null);setThreadError(errorText(error));}
    }finally{if(generation===threadLoadGeneration.current){setThreadLoading(false);setOlderLoading(false);}}
  },[staff]);

  useEffect(()=>{
    const timer=setTimeout(()=>void loadList(0,false),0);
    return ()=>{clearTimeout(timer);listLoadGeneration.current++};
  },[loadList]);
  useEffect(()=>{
    const timer=setTimeout(()=>{
      setBody("");setShared(false);setKind("message");setFile(null);setSendError("");proofGeneration.current++;setPreview(null);setClosureOpen(false);setShowInvite(false);setClosureReason("");sendRequest.current=null;
      if(activeId)void loadThread(activeId);else {setThread(null);setThreadError("");}
    },0);
    return ()=>{clearTimeout(timer);threadLoadGeneration.current++;proofGeneration.current++;};
  },[activeId,loadThread]);
  useEffect(()=>{
    // Refresh only visible pages; no private conversation content is persisted offline.
    const interval=setInterval(()=>{
      if(document.hidden)return;
      if(listPage===0)void loadList(0,false,true);
      if(activeId&&!olderLoading&&!sending&&!actionBusy)void loadThread(activeId,0,true,olderPage>0);
    },12_000);
    return ()=>clearInterval(interval);
  },[activeId,loadList,loadThread,listPage,olderLoading,sending,actionBusy,olderPage]);
  const linkedCase=useMemo(()=>!activeId&&enrollmentId?list?.cases.find(c=>c.role==="learner"&&c.enrollmentId===enrollmentId&&c.status==="open"&&c.category===(disputeRequested?"dispute":"training")):undefined,[list,activeId,enrollmentId,disputeRequested]);
  useEffect(()=>{if(linkedCase)router.replace(base+"?c="+encodeURIComponent(linkedCase.id));},[linkedCase,router,base]);
  useEffect(()=>{
    const box=scrollRef.current;
    if(box&&autoScroll.current)box.scrollTop=box.scrollHeight;
  },[current?.entries.length]);
  const logIn=staff?"/admin":"/login?next="+encodeURIComponent(base);
  const authMissing=listError.includes("Authentification")||listError.includes("Compte non actif");
  const newModal=newCaseOpen&&!staff&&!activeId&&!linkedCase;
  useEffect(()=>{
    if(!newModal)return;
    const previous=document.activeElement as HTMLElement|null;
    dialogRef.current?.querySelector<HTMLInputElement>('input:not([type="file"])')?.focus();
    return ()=>{if(previous?.isConnected)previous.focus();};
  },[newModal]);
  function dialogKey(event:KeyboardEvent<HTMLElement>){
    if(event.key==="Escape"){event.preventDefault();setNewCaseOpen(false);return;}
    if(event.key!=="Tab")return;
    const items=Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]),select,input,textarea,a[href]')||[]).filter(el=>el.tabIndex!==-1);
    const first=items[0],last=items.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  }

  async function createCase(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(creating)return;
    setCreating(true);setNewError("");
    try{
      const payload={category,subject:subject.trim(),body:firstMessage.trim(),...(enrollmentId?{enrollmentId}:{})};
      const requestId=requestFor(newRequest,JSON.stringify(payload));
      const result=await api<{case:AssistanceCase}>(false,"/api/assistance/cases",jsonBody({...payload,requestId}));
      newRequest.current=null;setNewCaseOpen(false);setSubject("");setFirstMessage("");
      selectCase(result.case.id);await loadList(0,false);
    }catch(error){setNewError(errorText(error));}finally{setCreating(false);}
  }
  async function send(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!current||!current.case.canWrite||sending)return;
    if(!body.trim()&&!file){setSendError("Écrivez un message ou ajoutez un justificatif.");return;}
    setSending(true);setSendError("");
    const id=current.case.id;
    try{
      const share=current.case.role==="instructor"||(shared&&current.case.instructorShared);
      const requestId=requestFor(sendRequest,JSON.stringify({id,body,kind,share,file:file?[file.name,file.size,file.lastModified]:null}));
      let options:RequestInit;
      if(file){
        const form=new FormData();form.set("requestId",requestId);form.set("body",body);form.set("shared",String(share));form.set("file",file);
        options={method:"POST",body:form};
      }else options=jsonBody({requestId,body,kind,shared:share});
      const result=await api<{entry:AssistanceEntry}>(staff,"/api/assistance/cases/"+id+"/messages"+query(staff),options);
      autoScroll.current=true;
      setThread(old=>old?.case.id===id?{...old,entries:uniqueEntries(old.entries,[result.entry])}:old);
      setBody("");setFile(null);setKind("message");sendRequest.current=null;
      if(fileInput.current)fileInput.current.value="";
      await loadThread(id,0,true,olderPage>0);await loadList(0,false,true);
    }catch(error){setSendError(errorText(error));}
    finally{setSending(false);}
  }
  async function invite(){
    if(!current?.case.canInvite||actionBusy)return;
    setActionBusy(true);setSendError("");
    const id=current.case.id;
    try{
      await api(staff,"/api/assistance/cases/"+id+"/invite-instructor"+query(staff),{method:"POST"});
      setShowInvite(false);await loadThread(id);await loadList(0,false);
    }catch(error){setSendError(errorText(error));}finally{setActionBusy(false);}
  }
  async function close(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!current?.case.canClose||actionBusy)return;
    setActionBusy(true);setSendError("");
    const id=current.case.id;
    try{
      await api(staff,"/api/assistance/cases/"+id+"/close"+query(staff),jsonBody({reason:closureReason}));
      setClosureOpen(false);setClosureReason("");await loadThread(id);await loadList(0,false);
    }catch(error){setSendError(errorText(error));}finally{setActionBusy(false);}
  }
  async function download(entry:AssistanceEntry){
    if(!current||!entry.attachment||downloadBusy)return;
    const caseId=current.case.id;
    const generation=++proofGeneration.current;
    const url="/api/assistance/cases/"+caseId+"/entries/"+entry.id+"/attachment"+query(staff);
    setDownloadBusy(entry.id);setSendError("");
    try{
      const res=await fetch(url,{headers:adminHeaders(staff),cache:"no-store",credentials:"same-origin"});
      if(!res.ok){const data=await res.json().catch(()=>null);throw new Error(data?.error||"Justificatif indisponible.");}
      if(!isAssistanceMime(entry.attachment.mime))throw new Error("Format de justificatif refusé.");
      const bytes=new Uint8Array(await res.arrayBuffer());
      if(bytes.length!==entry.attachment.size||bytes.length>MAX_ASSISTANCE_ATTACHMENT)throw new Error("Justificatif incomplet.");
      // In-memory, same-origin verified evidence, no storage URLs or offline copies.
      if(generation===proofGeneration.current)setPreview({caseId,name:entry.attachment.name,mime:entry.attachment.mime,bytes});
    }catch(error){setSendError(errorText(error));}finally{setDownloadBusy("");}
  }

  return <section className={styles.workspace} data-staff={String(staff)} aria-label="Fortia Assistance">
    <header className={styles.hero}>
      <Link href={staff?"/admin":"/messages"} className={styles.back}><ArrowLeft size={19}/> {staff?"Administration":"Messages"}</Link>
      <div className={styles.heroRow}>
        <div className={styles.heroIcon}><Headphones size={27}/></div>
        <div><span className={styles.eyebrow}>FORTIA HUB · {staff?"SERVICE CLIENTÈLE":"ESPACE PRIVÉ"}</span><h1>Fortia Assistance</h1><p>{staff?"Suivi des demandes, justificatifs et litiges.":"Une question ? Notre équipe vous accompagne."}</p></div>
      </div>
      <div className={styles.heroBadge}><LockKeyhole size={15}/> Échanges confidentiels, distincts de la messagerie habituelle.</div>
    </header>

    <div className={styles.columns} data-active={String(!!activeId)}>
      <aside className={styles.list} aria-label="Dossiers d'assistance">
        <div className={styles.listTitle}>
          <h2>{staff?"Dossiers clients":"Mes demandes"}</h2>
          <button type="button" className={styles.iconButton} title="Actualiser" aria-label="Actualiser" disabled={listLoading} onClick={()=>void loadList(0,false)}><RefreshCw size={18}/></button>
        </div>
        {!staff&&<button type="button" className={styles.primary} onClick={()=>{if(activeId)router.push(base);setNewCaseOpen(true);setCategory(disputeRequested?"dispute":enrollmentId?"training":"other");setSubject(disputeRequested?"Litige de formation":"");setFirstMessage("");setNewError("");newRequest.current=null;}}><Plus size={18}/> Nouvelle demande</button>}
        <div className={styles.filters} role="group" aria-label="Filtre des dossiers">
          {(["all","open","closed"] as const).map(item=><button type="button" key={item} aria-pressed={filter===item} onClick={()=>setFilter(item)}>{item==="all"?"Tous":item==="open"?"Ouverts":"Clôturés"}</button>)}
        </div>
        {listError&&<div className={styles.error} role="alert">{listError}{authMissing&&<Link href={logIn}> Se connecter</Link>}</div>}
        {listLoading&&!list&&<p role="status" className={styles.muted}>Chargement…</p>}
        {!listLoading&&!listError&&list?.cases.length===0&&<div className={styles.empty}><CircleHelp size={30}/><strong>Aucun dossier</strong><p>{staff?"Les demandes apparaîtront ici.":"Ouvrez une demande pour écrire à notre équipe."}</p></div>}
        <div className={styles.caseList}>
          {list?.cases.map(item=><button key={item.id} type="button" className={styles.caseCard} data-selected={String(item.id===activeId)} onClick={()=>selectCase(item.id)}>
            <div className={styles.caseCardTop}><span className={styles.tag} data-status={item.status}>{item.status==="closed"?"Clôturé":staff&&item.lastSenderRole!=="staff"?"À traiter":"Ouvert"}</span><small>{formatDate(item.updatedAt)}</small></div>
            <strong>{item.subject}</strong><span className={styles.cardMeta}>{ASSISTANCE_CATEGORIES[item.category]} {item.role==="instructor"?"· Invitation formateur":staff&&item.ownerName?"· "+item.ownerName:""}</span>
          </button>)}
        </div>
        {list?.hasMore&&<button className={styles.secondary} disabled={listLoading} onClick={()=>void loadList(listPage+1,true)}>Afficher plus de dossiers</button>}
        <p className={styles.privacy}><ShieldCheck size={16}/> Le formateur ne voit pas vos échanges privés avec l'assistance.</p>
      </aside>

      <main className={styles.thread} aria-label="Conversation d'assistance">
        {activeId&&<Link href={base} className={styles.mobileBack}><ArrowLeft size={18}/> Mes dossiers</Link>}
        {!activeId&&<div className={styles.emptyThread}><MessageSquare size={42}/><h2>Sélectionnez une demande</h2><p>{staff?"Ouvrez un dossier pour répondre et suivre son traitement.":"Retrouvez vos échanges avec l'assistance, vos preuves et le suivi de votre demande."}</p></div>}
        {activeId&&threadLoading&&!current&&<p role="status" className={styles.muted}>Chargement du dossier…</p>}
        {activeId&&threadError&&<div className={styles.error} role="alert">{threadError} <button type="button" onClick={()=>void loadThread(activeId)}>Réessayer</button></div>}
        {current&&<>
          <div className={styles.threadHeader}>
            <div><span className={styles.tag} data-status={current.case.status}>{current.case.status==="open"?"Dossier ouvert":"Dossier clôturé"}</span><h2>{current.case.subject}</h2><p>{ASSISTANCE_CATEGORIES[current.case.category]} · {staff?current.case.ownerName:current.case.role==="instructor"?"Vous participez comme formateur":"Service clientèle Fortia"}</p></div>
            <div className={styles.threadActions}>
              <button type="button" aria-label="Actualiser le dossier" title="Actualiser le dossier" className={styles.iconButton} onClick={()=>void loadThread(activeId)}><RefreshCw size={17}/></button>
              {current.case.canInvite&&<button type="button" className={styles.secondary} onClick={()=>setShowInvite(v=>!v)}><UserPlus size={17}/> Inviter le formateur</button>}
              {current.case.canClose&&<button type="button" className={styles.secondary} onClick={()=>setClosureOpen(v=>!v)}><CheckCircle2 size={17}/> Clôturer</button>}
            </div>
          </div>
          {current.case.enrollmentId&&<div className={styles.context}><ShieldCheck size={19}/><div><strong>{current.case.disputeState==="open"?"Litige Fortia Protection ouvert":current.case.disputeState==="resolved"?"Litige traité":current.case.disputeState==="unknown"?"Statut de protection non vérifiable":"Formation associée"}</strong><p>L'assistance ne modifie aucun solde. Les décisions financières se font dans Fortia Protection.</p>
            {staff&&<Link href="/admin">Consulter le module Fortia Protection</Link>}</div></div>}
          {current.case.invited&&<div className={styles.note}>Le formateur est invité. Il ne voit que les messages et preuves explicitement partagés avec lui.</div>}
          {showInvite&&current.case.canInvite&&<div className={styles.confirm}><strong>Inviter le formateur associé ?</strong><p>Le formateur sera notifié et pourra lire seulement les nouveaux échanges partagés. L'historique privé restera confidentiel.</p><div><button className={styles.secondary} onClick={()=>setShowInvite(false)}>Annuler</button><button className={styles.primary} disabled={actionBusy} onClick={()=>void invite()}>{actionBusy?"Invitation…":"Confirmer l'invitation"}</button></div></div>}
          {closureOpen&&current.case.canClose&&<form className={styles.confirm} onSubmit={close}><label>Motif de clôture<textarea maxLength={1000} required value={closureReason} onChange={e=>setClosureReason(e.target.value)} placeholder="Expliquez la clôture…" /></label><div><button type="button" className={styles.secondary} onClick={()=>setClosureOpen(false)}>Annuler</button><button type="submit" className={styles.primary} disabled={actionBusy||!closureReason.trim()}>Clôturer le dossier</button></div></form>}
          <div ref={scrollRef} className={styles.timeline} onScroll={e=>{const el=e.currentTarget;autoScroll.current=el.scrollHeight-el.scrollTop-el.clientHeight<65;}}>
            {current.hasMore&&<button type="button" className={styles.secondary} disabled={olderLoading} onClick={()=>void loadThread(current.case.id,olderPage+1,false,true)}>{olderLoading?"Chargement…":"Charger les échanges précédents"}</button>}
            {current.entries.map(entry=><article key={entry.id} className={styles.entry} data-mine={String(entry.mine)} data-kind={entry.kind}>
              <div className={styles.entryMeta}><strong>{entry.mine?"Vous":ASSISTANCE_ROLE_LABELS[entry.role]}</strong><time dateTime={entry.createdAt}>{formatDate(entry.createdAt)}</time></div>
              {entry.kind==="evidence"&&<span className={styles.evidenceTag}><FileText size={15}/> Justificatif</span>}
              {entry.shared&&<span className={styles.shareTag}>Partagé avec le formateur</span>}
              {entry.body&&<p>{entry.body}</p>}
              {entry.attachment&&<button type="button" className={styles.attachment} onClick={()=>void download(entry)} disabled={downloadBusy===entry.id}><Paperclip size={18}/><span>{entry.attachment.name}<small>{Math.ceil(entry.attachment.size/1024)} Ko · Consulter</small></span></button>}
            </article>)}
          </div>
          {sendError&&<div className={styles.error} role="alert">{sendError}</div>}
          {current.case.canWrite?<form className={styles.composer} onSubmit={send}>
            <div className={styles.composeTools}>
              <label><select aria-label="Type de message" value={kind} onChange={e=>setKind(e.target.value as "message"|"evidence")}>
                <option value="message">Message</option><option value="evidence">Justificatif texte</option>
              </select></label>
              <label className={styles.fileButton} title="Ajouter une preuve privée"><Paperclip size={17}/> <span>Justificatif</span><input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={event=>{
                const next=event.target.files?.[0]||null;
                if(next&&(!isAssistanceMime(next.type)||next.size>MAX_ASSISTANCE_ATTACHMENT||next.size<1)){setSendError("JPEG, PNG, WebP ou PDF, maximum 2 Mo.");event.target.value="";setFile(null);}
                else {setFile(next);setSendError("");}
              }}/></label>
            </div>
            {file&&<div className={styles.selectedFile}><span>{file.name}</span><button type="button" aria-label="Retirer le justificatif" onClick={()=>{setFile(null);if(fileInput.current)fileInput.current.value="";}}><X size={18}/></button></div>}
            {current.case.instructorShared&&current.case.role!=="instructor"&&<label className={styles.check}><input type="checkbox" checked={shared} onChange={e=>setShared(e.target.checked)}/> Partager ce message et ce justificatif avec le formateur</label>}
            {current.case.role==="instructor"&&<p className={styles.muted}>Votre message sera visible du client et de l'équipe.</p>}
            <label className={styles.messageLabel}><span className={styles.srOnly}>Votre message</span><textarea maxLength={4000} value={body} onChange={e=>setBody(e.target.value)} placeholder={file?"Décrivez ce justificatif (facultatif)…":"Écrivez votre message…"} rows={3}/></label>
            <div className={styles.composerBottom}><small>{body.length}/4000 · {(shared&&current.case.instructorShared)||current.case.role==="instructor"?"Échange partagé":"Privé avec l’assistance"}</small><button className={styles.primary} type="submit" disabled={sending||(!body.trim()&&!file)}><Send size={18}/> {sending?"Envoi…":"Envoyer"}</button></div>
          </form>:<div className={styles.note}>{current.case.status==="closed"?"Dossier clôturé. "+(current.case.closureReason||""):"Consultation uniquement. Aucun message ne peut être envoyé actuellement."}</div>}
        </>}
      </main>
    </div>
    {preview&&current?.case.id===preview.caseId&&<AssistanceProofPreview proof={preview} onClose={()=>{proofGeneration.current++;setPreview(null)}}/>}
    {newModal&&<div className={styles.overlay} role="presentation"><section role="dialog" ref={dialogRef} onKeyDown={dialogKey} aria-modal="true" aria-labelledby="new-assistance-title" className={styles.dialog}>
      <div className={styles.listTitle}><h2 id="new-assistance-title">Nouvelle demande</h2><button type="button" className={styles.iconButton} onClick={()=>setNewCaseOpen(false)} aria-label="Fermer"><X size={21}/></button></div>
      <form onSubmit={createCase}>
        <label>Motif<select required value={category} onChange={e=>setCategory(e.target.value as AssistanceCategory)}>
          {Object.entries(ASSISTANCE_CATEGORIES).filter(([key])=>key!=="dispute"||!!enrollmentId).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
        {enrollmentId&&<p className={styles.note}>Cette demande est liée à votre inscription Fortia Protection.</p>}
        {category==="dispute"&&<p className={styles.note}>Un litige doit déjà être déclaré depuis votre suivi de formation. Un message à l'assistance ne bloque pas lui-même les paiements.</p>}
        <label>Objet<input value={subject} maxLength={120} required onChange={e=>setSubject(e.target.value)} placeholder="Résumez votre question"/></label>
        <label>Votre demande<textarea value={firstMessage} required maxLength={4000} rows={5} onChange={e=>setFirstMessage(e.target.value)} placeholder="Expliquez le problème rencontré…"/></label>
        {newError&&<p className={styles.error} role="alert">{newError}</p>}
        <div className={styles.dialogBtns}><button type="button" className={styles.secondary} onClick={()=>setNewCaseOpen(false)}>Annuler</button><button type="submit" className={styles.primary} disabled={creating||!subject.trim()||!firstMessage.trim()}><Send size={17}/> {creating?"Envoi…":"Créer le dossier"}</button></div>
      </form>
    </section></div>}
  </section>;
}
