"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, CircleHelp, FileText, Headphones, LockKeyhole, MessageSquare, MoreVertical, Paperclip, Plus, RefreshCw, Search, Send, ShieldAlert, ShieldCheck, UserPlus, X, Link2 } from "lucide-react";
import {
  ASSISTANCE_CATEGORIES,ASSISTANCE_ROLE_LABELS,isAssistanceId,isAssistanceMime,MAX_ASSISTANCE_ATTACHMENT,assistanceMessagesHref,
  type AssistanceCategory,type AssistanceCase,type AssistanceEntry,
} from "@/lib/shared/fortiaAssistance";
import styles from "./FortiaAssistance.module.css";
import chat from "../messaging/FortiaMessages.module.css";
import {ChatAppearance,useChatTheme} from "../messaging/ChatAppearance";
import {AssistanceProofPreview,type EvidencePreview} from "./AssistanceProofPreview";

const trainingReportHref=(id?:string)=>"/formation-accompagnee"+(id?"/"+encodeURIComponent(id):"")+"?report=1";

type CaseList={cases:AssistanceCase[];hasMore:boolean;writable:boolean;purchaseEligible?:boolean};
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
  const rawCase=params.get("c")||params.get("case"), rawEnrollment=params.get("enrollmentId");
  const activeId=isAssistanceId(rawCase)?rawCase.toLowerCase():"";
  const enrollmentId=isAssistanceId(rawEnrollment)?rawEnrollment.toLowerCase():"";
  const rawPurchaseCourse=params.get("courseId");
  const purchaseCourseId=!staff&&!enrollmentId&&params.get("purchaseIssue")==="1"&&isAssistanceId(rawPurchaseCourse)?rawPurchaseCourse.toLowerCase():"";
  const disputeRequested=!staff&&!!enrollmentId&&params.get("dispute")==="1";
  const base=staff?"/admin/assistance":assistanceMessagesHref();
  const href=useCallback((values:Record<string,string>={},preserveEnrollment=true)=>{
    const q=new URLSearchParams(staff?{}:{section:"assistance"});
    if(staff&&preserveEnrollment&&enrollmentId)q.set("enrollmentId",enrollmentId);
    for(const [key,value] of Object.entries(values))q.set(key,value);
    return (staff?"/admin/assistance":"/messages")+(q.size?"?"+q.toString():"");
  },[staff,enrollmentId]);
  const theme=useChatTheme();
  const pageRef=useRef<HTMLElement|null>(null);
  const [search,setSearch]=useState(""),[debouncedSearch,setDebouncedSearch]=useState("");
  const [menuOpen,setMenuOpen]=useState(false),[notice,setNotice]=useState("");
  const menuRef=useRef<HTMLDivElement|null>(null);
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
  const [category,setCategory]=useState<AssistanceCategory>(disputeRequested?"dispute":enrollmentId||purchaseCourseId?"training":"other");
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
  const activeCaseRef=useRef(activeId);
  activeCaseRef.current=activeId;
  const proofGeneration=useRef(0);
  const listLoadGeneration=useRef(0);
  const fileInput=useRef<HTMLInputElement|null>(null);
  const scrollRef=useRef<HTMLDivElement|null>(null);
  const autoScroll=useRef(true);
  const current=thread?.case.id===activeId?thread:null;

  const selectCase=useCallback((id:string)=>{router.push(href({c:id}));},[router,href]);
  useEffect(()=>{
    const timer=setTimeout(()=>setDebouncedSearch(search.trim()),260);
    return ()=>clearTimeout(timer);
  },[search]);
  useEffect(()=>{
    const viewport=window.visualViewport,root=pageRef.current;
    if(!viewport||!root)return;
    const resize=()=>{if(viewport.scale===1)root.style.setProperty("--chat-visible-height",Math.round(viewport.height)+"px")};
    resize(); viewport.addEventListener("resize",resize);
    return ()=>{viewport.removeEventListener("resize",resize);root.style.removeProperty("--chat-visible-height")};
  },[]);
  useEffect(()=>{
    if(!menuOpen)return;
    const pointer=(event:PointerEvent)=>{if(event.target instanceof Node&&!menuRef.current?.contains(event.target))setMenuOpen(false)};
    const key=(event:globalThis.KeyboardEvent)=>{if(event.key==="Escape")setMenuOpen(false)};
    document.addEventListener("pointerdown",pointer);document.addEventListener("keydown",key);
    return ()=>{document.removeEventListener("pointerdown",pointer);document.removeEventListener("keydown",key)};
  },[menuOpen]);
  const loadList=useCallback(async(page=0,append=false,quiet=false)=>{
    const generation=++listLoadGeneration.current;
    if(!quiet)setListLoading(true);
    try{
      const data=await api<CaseList>(staff,"/api/assistance/cases"+query(staff,{page:String(page),status:filter,...(enrollmentId?{enrollmentId}:{}),...(purchaseCourseId?{courseId:purchaseCourseId,purchaseIssue:"1"}:{}),...(debouncedSearch?{q:debouncedSearch}:{})}));
      if(generation!==listLoadGeneration.current)return;
      setList(old=>append&&old?{...data,cases:[...new Map([...old.cases,...data.cases].map(c=>[c.id,c])).values()]}:data);
      setListPage(page);setListError("");
    }catch(error){
      if(generation!==listLoadGeneration.current)return;
      if(error instanceof ApiError&&(error.status===401||error.status===403)){setList(null);setThread(null);proofGeneration.current++;setPreview(null);}
      if(!quiet||error instanceof ApiError&&(error.status===401||error.status===403))setListError(errorText(error));
    }finally{if(generation===listLoadGeneration.current)setListLoading(false);}
  },[staff,filter,enrollmentId,purchaseCourseId,debouncedSearch]);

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
      setMenuOpen(false);setNotice("");setBody("");setShared(false);setKind("message");setFile(null);setSendError("");proofGeneration.current++;setPreview(null);setClosureOpen(false);setShowInvite(false);setClosureReason("");sendRequest.current=null;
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
  const linkedCase=useMemo(()=>!staff&&!activeId&&(enrollmentId||purchaseCourseId)?list?.cases.find(c=>c.role==="learner"&&c.status==="open"&&(purchaseCourseId?c.purchaseCourseId===purchaseCourseId:c.enrollmentId===enrollmentId&&c.category===(disputeRequested?"dispute":"training"))):undefined,[staff,list,activeId,enrollmentId,purchaseCourseId,disputeRequested]);
  useEffect(()=>{if(linkedCase)router.replace(href({c:linkedCase.id}));},[linkedCase,router,href]);
  useEffect(()=>{
    const box=scrollRef.current;
    if(box&&autoScroll.current)box.scrollTop=box.scrollHeight;
  },[current?.entries.length]);
  const logIn=staff?"/admin":"/login?next="+encodeURIComponent(activeId?href({c:activeId}):enrollmentId?href({enrollmentId,...(disputeRequested?{dispute:"1"}:{})}):purchaseCourseId?href({courseId:purchaseCourseId,purchaseIssue:"1"}):base);
  const authMissing=listError.includes("Authentification")||listError.includes("Compte non actif");
  const composingNew=!staff&&!activeId&&!linkedCase&&(purchaseCourseId?list?.purchaseEligible===true&&!listError:(params.get("new")==="1"||!!enrollmentId&&!!list&&!listError));
  const startNew=()=>{
    setCategory(disputeRequested?"dispute":enrollmentId||purchaseCourseId?"training":"other");
    setSubject("");setFirstMessage("");setNewError("");newRequest.current=null;
    router.push(href({new:"1",...(!staff&&enrollmentId?{enrollmentId,...(disputeRequested?{dispute:"1"}:{})}:{}),...(purchaseCourseId?{courseId:purchaseCourseId,purchaseIssue:"1"}:{})}));
  };
  function backToList(){router.replace(href())}
  async function copyLink(){
    if(!activeId)return;
    try{await navigator.clipboard.writeText(window.location.origin+href({c:activeId}));setNotice("Lien du dossier copié.");}
    catch{setNotice("Copiez le lien depuis la barre d’adresse.");}
    setMenuOpen(false);
  }
  async function createCase(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(creating)return;
    setCreating(true);setNewError("");
    try{
      const payload={category:purchaseCourseId?"training":category,subject:subject.trim()||(purchaseCourseId?"Signalement de formation achetée":ASSISTANCE_CATEGORIES[category]),body:firstMessage.trim(),...(enrollmentId?{enrollmentId}:{}),...(purchaseCourseId?{courseId:purchaseCourseId}:{})};
      const requestId=requestFor(newRequest,JSON.stringify(payload));
      const result=await api<{case:AssistanceCase}>(false,"/api/assistance/cases",jsonBody({...payload,requestId}));
      newRequest.current=null;setSubject("");setFirstMessage("");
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
      if(activeCaseRef.current===id){
        setBody("");setFile(null);setKind("message");setShared(false);sendRequest.current=null;
        if(fileInput.current)fileInput.current.value="";
        await loadThread(id,0,true,olderPage>0);
      }
      await loadList(0,false,true);
    }catch(error){if(activeCaseRef.current===id)setSendError(errorText(error));}
    finally{setSending(false);}
  }
  async function invite(){
    if(!current?.case.canInvite||actionBusy)return;
    setActionBusy(true);setSendError("");
    const id=current.case.id;
    try{
      await api(staff,"/api/assistance/cases/"+id+"/invite-instructor"+query(staff),{method:"POST"});
      if(activeCaseRef.current===id){setShowInvite(false);await loadThread(id)}await loadList(0,false);
    }catch(error){if(activeCaseRef.current===id)setSendError(errorText(error));}finally{setActionBusy(false);}
  }
  async function close(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!current?.case.canClose||actionBusy)return;
    setActionBusy(true);setSendError("");
    const id=current.case.id;
    try{
      await api(staff,"/api/assistance/cases/"+id+"/close"+query(staff),jsonBody({reason:closureReason}));
      if(activeCaseRef.current===id){setClosureOpen(false);setClosureReason("");await loadThread(id)}await loadList(0,false);
    }catch(error){if(activeCaseRef.current===id)setSendError(errorText(error));}finally{setActionBusy(false);}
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
    }catch(error){if(activeCaseRef.current===caseId)setSendError(errorText(error));}finally{setDownloadBusy("");}
  }

  const visibleCases=list?.cases||[];
  const threadOpen=!!activeId||composingNew;
  const caseTitle=current?.case.subject||"Conversation";
  const contextTitle=current?.case.disputeState==="open"?"Litige Fortia Protection ouvert":current?.case.disputeState==="resolved"?"Litige traité":current?.case.disputeState==="unknown"?"Statut de protection non vérifiable":"Formation associée";
  return <section ref={pageRef} className={chat.workspace+" "+styles.workspace} data-chat-theme={theme} data-staff={String(staff)} aria-label="Fortia Assistance">
    <aside className={chat.sidebar} aria-label="Dossiers d'assistance" data-collapsed={threadOpen}>
      <header className={chat.listHeader}>
        <Link href={staff?"/admin":"/"} className={chat.iconButton} aria-label={staff?"Retour à l’administration":"Retour à l’accueil"}><ArrowLeft size={19}/></Link>
        <div className={chat.listHeading}>
          <span className={chat.eyebrow}><LockKeyhole size={11}/> {staff?"Service clientèle":"Échanges privés"}</span>
          <h1>{staff?"Assistance":"Messages"}</h1>
        </div>
        <ChatAppearance choice={theme}/>
        <button type="button" className={chat.iconButton} title="Actualiser" aria-label="Actualiser" disabled={listLoading} onClick={()=>void loadList()}><RefreshCw size={17}/></button>
      </header>
      <div className={chat.listTools}>
        {!staff&&<div className={chat.channelTabs} role="group" aria-label="Espace de messagerie">
          <Link href="/messages"><MessageSquare size={16}/> Messages</Link>
          <Link href={base} className={chat.assistanceTab} aria-current="page" aria-label="Assistance" title="Fortia Assistance · Service clientèle"><span className={chat.assistanceTabIcon}><Headphones size={22} aria-hidden="true"/></span><span>Assistance</span></Link>
        </div>}
        <div className={styles.listTitle}><div><h2>Fortia Assistance</h2><p className={styles.muted}>{staff?"Dossiers clients":"Notre équipe vous accompagne."}</p></div>
          {!staff&&<button type="button" className={styles.primary+" "+styles.newButton} aria-label="Nouvelle demande" disabled={list?.writable===false||!!purchaseCourseId&&list?.purchaseEligible!==true} onClick={startNew}><Plus size={18}/> Nouveau</button>}
        </div>
        {purchaseCourseId&&list&&list.purchaseEligible!==true&&!linkedCase&&<p className={styles.note} role="status">Aucun achat actif de cette formation n’a été vérifié. <Link href={base}>Contacter l’assistance sans lien d’achat</Link></p>}
        {enrollmentId&&staff&&<div className={styles.filterNotice}><span>Dossiers de cette inscription</span><Link href={href({},false)}>Tout afficher</Link></div>}
        <label className={chat.searchField}><Search size={16}/><input type="search" maxLength={120} aria-label="Rechercher un dossier" placeholder="Rechercher un dossier…" value={search} onChange={e=>setSearch(e.target.value)}/>{search&&<button type="button" aria-label="Effacer la recherche" onClick={()=>setSearch("")}><X size={15}/></button>}</label>
        <div className={chat.roleFilters} role="group" aria-label="Filtre des dossiers">
          {(["all","open","closed"] as const).map(item=><button type="button" key={item} aria-pressed={filter===item} onClick={()=>{if(item!==filter){setFilter(item);setListLoading(true)}}}>{item==="all"?"Tous":item==="open"?"Ouverts":"Clôturés"}</button>)}
        </div>
      </div>
      <div className={chat.listScroll} data-chat-swipe-zone aria-busy={listLoading}>
        {listError&&<p className={chat.errorNote} role="alert">{listError} {authMissing&&<Link href={logIn}>Se connecter</Link>}</p>}
        {listLoading&&<p role="status" className={chat.loading}>Chargement…</p>}
        {!listLoading&&!listError&&list&&visibleCases.length===0&&<div className={chat.emptyList}><span className={chat.emptyIcon}><CircleHelp size={25}/></span><strong>{search?"Aucun résultat":"Aucun dossier"}</strong><p>{search?"Essayez un autre terme.":staff?"Les demandes des clients apparaîtront ici.":"Écrivez à notre équipe pour commencer."}</p>{!staff&&!search&&!purchaseCourseId&&<button type="button" className={chat.textButton} onClick={startNew}>Commencer une conversation</button>}</div>}
        {visibleCases.map(item=><button key={item.id} type="button" className={chat.threadButton} data-chat-swipe-row aria-current={item.id===activeId?"true":undefined} onClick={()=>selectCase(item.id)}>
          <span className={chat.avatar} aria-hidden="true">{staff?(item.ownerName||"C").slice(0,1).toUpperCase():<Headphones size={21}/>}</span>
          <span className={chat.threadInfo}>
            <span className={chat.threadTopline}><strong>{staff&&item.ownerName?item.ownerName:item.subject}</strong><time dateTime={item.updatedAt}>{formatDate(item.updatedAt)}</time></span>
            <span className={chat.threadContext}><MessageSquare size={13}/><span>{staff?item.subject:item.purchaseCourseId?"Formation achetée":ASSISTANCE_CATEGORIES[item.category]}</span></span>
            <span className={chat.threadPreview}><span>{item.role==="instructor"?"Invitation formateur":staff?ASSISTANCE_CATEGORIES[item.category]:item.lastSenderRole==="staff"?"Réponse de l’assistance":"Votre demande"}</span><span className={styles.tag} data-status={item.status}>{item.status==="closed"?"Clôturé":staff&&item.lastSenderRole!=="staff"?"À traiter":"Ouvert"}</span></span>
          </span>
        </button>)}
        {list?.hasMore&&<button type="button" className={chat.iconLabeled} disabled={listLoading} onClick={()=>void loadList(listPage+1,true)}>Afficher plus de dossiers</button>}
      </div>
      <p className={styles.sidebarPrivacy}><ShieldCheck size={15}/> Les échanges privés ne sont jamais partagés automatiquement.</p>
    </aside>

    <section className={chat.thread+" "+styles.thread} data-empty={!threadOpen} aria-label="Conversation d'assistance">
      {!threadOpen&&<div className={chat.threadStage}><div className={chat.emptyThread}><span className={chat.emptyIcon}><Headphones size={32}/></span><h2>Bienvenue dans Fortia Assistance</h2><p>{staff?"Sélectionnez un dossier pour répondre à un client.":"Sélectionnez une conversation ou écrivez-nous. Vos échanges restent confidentiels."}</p>{!staff&&!purchaseCourseId&&<button type="button" className={styles.primary} onClick={startNew}><Plus size={18}/> Écrire à l’assistance</button>}</div></div>}
      {composingNew&&<>
        <header className={chat.threadHeader}><button type="button" className={chat.iconButton} aria-label="Retour aux dossiers" onClick={backToList}><ArrowLeft size={19}/></button><span className={chat.avatar}><Headphones size={21}/></span><div className={chat.activeContact}><h2>{purchaseCourseId?"Signalement de formation":"Nouvelle demande"}</h2><div className={chat.activeMeta}><span><LockKeyhole size={12}/> Privé · Fortia Assistance</span></div></div><ChatAppearance choice={theme}/></header>
        <div className={chat.threadStage}><div className={chat.messageScroll+" "+styles.intake}>
          <div className={chat.messageLine}><div className={chat.bubble}>{purchaseCourseId?"Bonjour ! Décrivez le problème rencontré avec votre formation achetée. Notre équipe examinera votre demande.":"Bonjour ! 👋 Comment pouvons-nous vous aider ? Sélectionnez un sujet, puis envoyez votre message."}</div></div>
          {!purchaseCourseId&&<div className={styles.intakeChoices} role="group" aria-label="Motif de votre demande">
            {Object.entries(ASSISTANCE_CATEGORIES).filter(([key])=>key!=="dispute"||!!enrollmentId).map(([key,label])=><button type="button" key={key} aria-pressed={category===key} onClick={()=>setCategory(key as AssistanceCategory)}>{label}</button>)}
          </div>}
          {purchaseCourseId&&<p className={styles.note}>Achat vérifié · le signalement ouvre un dossier d’assistance, sans remboursement ni mouvement d’argent automatique.</p>}
          {enrollmentId&&<p className={styles.note}>Votre demande est liée à une inscription Fortia Protection.</p>}
          {category==="dispute"&&<p className={styles.note}>Le litige doit être déclaré d’abord dans le suivi de la formation. Ce message ne bloque pas lui-même les versements. <Link href={trainingReportHref(enrollmentId)}>Ouvrir le suivi et déclarer le litige</Link></p>}
          <details className={styles.subjectDetails}><summary>Préciser l’objet (facultatif)</summary><label><span className={styles.srOnly}>Objet</span><input value={subject} maxLength={120} onChange={e=>setSubject(e.target.value)} placeholder="Objet de votre question"/></label></details>
        </div></div>
        {newError&&<p className={chat.errorNote} role="alert">{newError}</p>}
        <form className={chat.composer} onSubmit={createCase}><div className={chat.composerRow}><label className={styles.srOnly} htmlFor="first-assistance-message">Votre demande</label><textarea id="first-assistance-message" className={chat.composerInput} value={firstMessage} onChange={e=>setFirstMessage(e.target.value)} required maxLength={4000} rows={2} placeholder="Écrivez votre message…"/><button type="submit" className={chat.sendButton} aria-label="Créer le dossier" title="Envoyer le premier message" disabled={creating||!firstMessage.trim()}><Send size={19}/></button></div><p className={styles.privateCaption}><LockKeyhole size={12}/> Conversation privée avec l’assistance</p></form>
      </>}
      {activeId&&<>
        <header className={chat.threadHeader}>
          <button type="button" className={chat.iconButton} aria-label="Retour aux dossiers" onClick={backToList}><ArrowLeft size={19}/></button>
          <span className={chat.avatar} aria-hidden="true">{staff?(current?.case.ownerName||"C").slice(0,1).toUpperCase():<Headphones size={21}/>}</span>
          <div className={chat.activeContact}><h2 title={caseTitle}>{caseTitle}</h2><div className={chat.activeMeta}><span>{current?(staff?current.case.ownerName:current.case.role==="instructor"?"Invitation formateur":"Fortia Assistance"): "Service clientèle"}</span>{current&&<span className={styles.tag} data-status={current.case.status}>{current.case.status==="open"?"Ouvert":"Clôturé"}</span>}</div></div>
          <ChatAppearance choice={theme}/>
          <div ref={menuRef} className={styles.menuAnchor}>
            <button className={chat.iconButton} type="button" aria-label="Options de la conversation" aria-haspopup="menu" aria-expanded={menuOpen} onClick={()=>setMenuOpen(v=>!v)}><MoreVertical size={19}/></button>
            {menuOpen&&<div className={chat.threadMenu} role="menu">
              <button className={chat.menuItem} role="menuitem" onClick={()=>{setMenuOpen(false);void loadThread(activeId)}}><RefreshCw size={16}/> Actualiser le dossier</button>
              <button className={chat.menuItem} role="menuitem" onClick={()=>void copyLink()}><Link2 size={16}/> Copier le lien du dossier</button>
              {current?.case.canInvite&&<button className={chat.menuItem} role="menuitem" onClick={()=>{setMenuOpen(false);setShowInvite(true);setClosureOpen(false)}}><UserPlus size={16}/> Inviter le formateur</button>}
              {current?.case.canClose&&<button className={chat.menuItem} role="menuitem" onClick={()=>{setMenuOpen(false);setClosureOpen(true);setShowInvite(false)}}><CheckCircle2 size={16}/> Clôturer</button>}
            </div>}
          </div>
        </header>
        {threadLoading&&!current&&<div className={chat.threadStage}><div className={chat.emptyThread}><p role="status">Chargement du dossier…</p></div></div>}
        {threadError&&<div className={chat.threadStage}><div className={chat.emptyThread}><p className={chat.errorNote} role="alert">{threadError}</p><button className={chat.iconLabeled} onClick={()=>void loadThread(activeId)}>Réessayer</button></div></div>}
        {current&&<>
          {current.case.enrollmentId&&<details className={styles.context}><summary><ShieldCheck size={17}/> {contextTitle}</summary><p>L'assistance ne modifie aucun solde. Les décisions financières se font dans Fortia Protection.</p>{staff&&<Link href="/admin">Consulter le module Fortia Protection</Link>}</details>}
          {!staff&&current.case.role==="learner"&&current.case.enrollmentId&&current.case.disputeState==="open"&&<div className={styles.reportContext}><Link className={styles.reportLink} href={"/formation-accompagnee/"+encodeURIComponent(current.case.enrollmentId)}><ShieldAlert size={17} aria-hidden="true"/><span>Consulter le litige de formation</span></Link></div>}
          {current.case.purchaseCourseId&&<details className={styles.context}><summary><ShieldCheck size={17}/> Signalement de formation achetée</summary><p>Achat vérifié à la création du dossier. Aucun mouvement d’argent automatique.</p>{staff&&<p>Formation : {current.case.purchaseCourseId}<br/>Commande : {current.case.purchaseOrderId}</p>}</details>}
          {current.case.invited&&<div className={styles.shareNotice}><LockKeyhole size={14}/><span>Formateur invité · seuls les messages explicitement partagés lui sont visibles.</span></div>}
          <div className={chat.threadStage}><div ref={scrollRef} className={chat.messageScroll} onScroll={e=>{const el=e.currentTarget;autoScroll.current=el.scrollHeight-el.scrollTop-el.clientHeight<65;}}>
            {current.hasMore&&<button type="button" className={chat.textButton} disabled={olderLoading} onClick={()=>void loadThread(current.case.id,olderPage+1,false,true)}>{olderLoading?"Chargement…":"Charger les échanges précédents"}</button>}
            {!current.entries.length&&<div className={chat.firstMessage}><span className={chat.emptyIcon}><MessageSquare size={22}/></span><p>Vous pouvez écrire votre premier message.</p></div>}
            {current.entries.map((entry,index)=><div key={entry.id} className={styles.messageGroup}>
              {(index===0||new Date(current.entries[index-1].createdAt).toDateString()!==new Date(entry.createdAt).toDateString())&&<div className={chat.dayDivider}><time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleDateString("fr-FR",{day:"numeric",month:"long",year:"numeric"})}</time></div>}
              <article className={chat.messageLine+(entry.kind==="system"?" "+styles.systemLine:"")} data-mine={String(entry.mine)}>
                <div className={chat.bubble}>
                  {entry.kind!=="system"&&<span className={styles.entryAuthor}>{entry.mine?"Vous":ASSISTANCE_ROLE_LABELS[entry.role]}</span>}
                  <div className={styles.entryLabels}>{entry.kind==="evidence"&&<span className={styles.evidenceTag}><FileText size={13}/> Justificatif</span>}{entry.shared&&<span className={styles.shareTag}>Partagé avec le formateur</span>}</div>
                  {entry.body&&<p className={styles.messageBody}>{entry.body}</p>}
                  {entry.attachment&&<button type="button" className={chat.attachment+" "+styles.attachment} onClick={()=>void download(entry)} disabled={downloadBusy===entry.id}><Paperclip size={17}/><span>{entry.attachment.name}<small>{Math.ceil(entry.attachment.size/1024)} Ko · Consulter</small></span></button>}
                  <div className={chat.messageMeta}><time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"})}</time></div>
                </div>
              </article>
            </div>)}
          </div></div>
          {showInvite&&current.case.canInvite&&<div className={styles.confirm}><strong>Inviter le formateur associé ?</strong><p>Il sera notifié et ne pourra lire que les nouveaux échanges partagés. L'historique privé restera confidentiel.</p><div><button className={styles.secondary} onClick={()=>setShowInvite(false)}>Annuler</button><button className={styles.primary} disabled={actionBusy} onClick={()=>void invite()}>{actionBusy?"Invitation…":"Confirmer l'invitation"}</button></div></div>}
          {closureOpen&&current.case.canClose&&<form className={styles.confirm} onSubmit={close}><label>Motif de clôture<textarea maxLength={1000} required value={closureReason} onChange={e=>setClosureReason(e.target.value)} placeholder="Expliquez la clôture…" rows={2}/></label><div><button type="button" className={styles.secondary} onClick={()=>setClosureOpen(false)}>Annuler</button><button type="submit" className={styles.primary} disabled={actionBusy||!closureReason.trim()}>Clôturer le dossier</button></div></form>}
          {notice&&<p role="status" className={chat.notice}>{notice}</p>}
          {sendError&&<p className={chat.errorNote} role="alert">{sendError}</p>}
          {current.case.canWrite?<form className={chat.composer} onSubmit={send}>
            <div className={styles.composeTools}>
              <label><select aria-label="Type de message" value={kind} onChange={e=>setKind(e.target.value as "message"|"evidence")}><option value="message">Message</option><option value="evidence">Justificatif texte</option></select></label>
              {current.case.instructorShared&&current.case.role!=="instructor"&&<label className={styles.check}><input type="checkbox" checked={shared} onChange={e=>setShared(e.target.checked)}/> Partager ce message avec le formateur</label>}
            </div>
            {file&&<div className={chat.pendingFile+" "+styles.selectedFile}><span>{file.name}</span><button type="button" aria-label="Retirer le justificatif" onClick={()=>{setFile(null);if(fileInput.current)fileInput.current.value=""}}><X size={18}/></button></div>}
            <div className={chat.composerRow}>
              <label className={chat.iconButton+" "+styles.fileButton} title="Ajouter un justificatif"><Paperclip size={20}/><span className={styles.srOnly}>Ajouter un justificatif</span><input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" aria-label="Ajouter un justificatif" onChange={event=>{const next=event.target.files?.[0]||null;if(next&&(!isAssistanceMime(next.type)||next.size>MAX_ASSISTANCE_ATTACHMENT||next.size<1)){setSendError("JPEG, PNG, WebP ou PDF, maximum 2 Mo.");event.target.value="";setFile(null);}else {setFile(next);setSendError("");}}}/></label>
              <label className={styles.srOnly} htmlFor="assistance-message-body">Votre message</label><textarea id="assistance-message-body" className={chat.composerInput} maxLength={4000} value={body} onChange={e=>setBody(e.target.value)} placeholder={file?"Décrivez ce justificatif…":"Écrivez votre message…"} rows={2}/>
              <button className={chat.sendButton} type="submit" aria-label="Envoyer" title="Envoyer" disabled={sending||(!body.trim()&&!file)}><Send size={19}/></button>
            </div>
            <p className={styles.privateCaption}><LockKeyhole size={12}/> {(shared&&current.case.instructorShared)||current.case.role==="instructor"?"Échange partagé avec les participants":"Privé avec l’assistance"}</p>
          </form>:<div className={styles.closedNotice}>{current.case.status==="closed"?"Dossier clôturé. "+(current.case.closureReason||""):"Consultation uniquement. Aucun message ne peut être envoyé actuellement."}</div>}
        </>}
      </>}
    </section>
    {preview&&current?.case.id===preview.caseId&&<AssistanceProofPreview proof={preview} onClose={()=>{proofGeneration.current++;setPreview(null)}}/>}
  </section>;
}
