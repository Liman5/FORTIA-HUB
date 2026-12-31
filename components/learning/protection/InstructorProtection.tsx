"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarClock, CheckCircle2, ChevronDown, ClipboardCheck, ExternalLink, Loader2, LockKeyhole, Plus, ShieldCheck, Trash2, Video } from "lucide-react";
import { useAuth } from "@/lib/store/domains/contexts";
import {
  blankOffer, blankSession, enrollmentLabel, fcfa, installmentLabel, isoToLocalInput, localDateLabel,
  localInputToIso, localZone, modeLabel, platformLabel, sessionInstallment, splitInstallments, weekdayLabel, releaseLabel,
  toOfferPayload, validMeetingLink, validateOffer, type AccompanimentMode, type EnrollmentView, type MeetingPlatform,
  type Offer, type PlanSession, type SessionView, type SlotTimezone, type ReleasePolicy,
} from "./instructorModel";
import s from "./InstructorProtection.module.css";
const API = "/api/academy/protection";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { cache: "no-store", credentials: "same-origin", ...init,
    headers: { "Content-Type": "application/json", ...init.headers } });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.success === false) {
    throw new Error(typeof data?.error === "string" ? data.error : typeof data?.error?.message === "string" ? data.error.message :
      response.status === 403 ? "Vous n'êtes pas autorisé à gérer cet élément." : "L'opération a échoué. Réessayez.");
  }
  if (!data || typeof data !== "object") throw new Error("Réponse du serveur indisponible.");
  return data as T;
}
function DateField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [input, setInput] = useState(isoToLocalInput(value)), lastEmitted = useRef(value);
  useEffect(() => { if (value !== lastEmitted.current) { lastEmitted.current = value; setInput(isoToLocalInput(value)); } }, [value]);
  return <label>{label}<input required aria-label={label} type="datetime-local" value={input} onChange={e => {
    const next = e.target.value, iso = localInputToIso(next); setInput(next); lastEmitted.current = iso; onChange(iso);
  }}/>{input && !localInputToIso(input) && <small role="alert">Cette heure locale est invalide.</small>}</label>;
}
function SessionForm({ session, index, count, platform, remove, onChange }: { session: PlanSession; index: number; count: number; platform: MeetingPlatform; remove?: () => void; onChange: (patch: Partial<PlanSession>) => void }) {
  return <article className={s.session}>
    <div className={s.spread}><h3>Séance {index + 1}</h3>
      <div className={s.row}><span className={s.pill}>Tranche {sessionInstallment(index, count)}</span>
        {remove && <button type="button" className={s.danger} aria-label={"Retirer la séance " + (index + 1)} onClick={remove}><Trash2/></button>}</div>
    </div>
    <label>Titre de la séance<input maxLength={150} value={session.title} onChange={e => onChange({ title: e.target.value })}/></label>
    <label>Objectif / chapitre<textarea rows={2} maxLength={2000} value={session.objective} onChange={e => onChange({ objective: e.target.value })}/></label>
    <div className={s.grid}>
      <label>Jour récurrent<select value={session.weekday} onChange={e => onChange({ weekday: Number(e.target.value) })}>{Object.entries(weekdayLabel).map(([day,name])=><option key={day} value={day}>{name}</option>)}</select></label>
      <label>Heure locale<input type="time" required value={session.localTime} onChange={e=>onChange({localTime:e.target.value})}/></label>
      <label>Durée en minutes<input type="number" inputMode="numeric" min={5} max={720} step={1} value={session.durationMinutes || ""} onChange={e=>onChange({durationMinutes:Number(e.target.value)})}/></label>
      <label>Fuseau horaire<select value={session.timezone} onChange={e=>onChange({timezone:e.target.value as SlotTimezone})}><option value="Africa/Lome">Togo (Africa/Lome · UTC+0)</option><option value="UTC">UTC (heure universelle)</option></select></label>
    </div>
    <label>Lien privé {platformLabel[platform]}<input type="url" autoComplete="off" spellCheck={false} maxLength={2048} placeholder="https://..." value={session.meetingUrl} onChange={e=>onChange({meetingUrl:e.target.value})}/></label>
    <p className={s.privacy}><LockKeyhole/>Ce lien n'est jamais affiché sur la fiche publique. Il est réservé aux participants autorisés.</p>
    <small>{weekdayLabel[session.weekday]} à {session.localTime} ({session.timezone}) · {session.durationMinutes} min.</small>
  </article>;
}
function OfferForm({ offer, onChange, remove }: { offer: Offer; onChange: (patch: Partial<Offer>) => void; remove?: () => void }) {
  const halves = splitInstallments(offer.priceFcfa || 0);
  return <article className={s.offer}>
    <div className={s.spread}><div><h2>{modeLabel[offer.mode]}</h2><p>{offer.mode==="live"?"Séances guidées à des créneaux définis.":"Supports et séances guidées."}</p></div>
      <span className={s.pill} data-status={offer.active ? "active" : "draft"}>{offer.active ? "Activée" : "Inactive"}</span></div>
    <label>Nom de la formule<input maxLength={150} value={offer.title} onChange={e=>onChange({title:e.target.value})}/></label>
    <label>Ce qui est inclus<textarea maxLength={2000} rows={3} placeholder="Expliquez l'accompagnement, les supports et les objectifs." value={offer.description} onChange={e=>onChange({description:e.target.value})}/></label>
    <div className={s.grid}>
      <label>Tarif total (FCFA)<input inputMode="numeric" type="number" min={2} max={100000000} step={1} value={offer.priceFcfa||""} onChange={e=>onChange({priceFcfa:Number(e.target.value)})}/></label>
      <label>Plateforme de visioconférence<select value={offer.platform} onChange={e=>onChange({platform:e.target.value as MeetingPlatform})}>{Object.entries(platformLabel).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
    </div>
    <div className={s.grid}><div className={s.installment}><small>Tranche 1</small><strong className={s.amount}>{fcfa(halves[0])}</strong><small>Première partie des séances.</small></div>
      <div className={s.installment}><small>Tranche 2</small><strong className={s.amount}>{fcfa(halves[1])}</strong><small>Seconde partie des séances.</small></div></div>
    <label>Règle de versement<select value={offer.releasePolicy} onChange={e=>onChange({releasePolicy:e.target.value as ReleasePolicy})}>{Object.entries(releaseLabel).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select><small>Les deux tranches de paiement restent protégées. Le montant n'est libéré qu'après les validations et contrôles prévus.</small></label>
    <p className={s.info}><strong>Créneaux hebdomadaires récurrents</strong><br/>Planifiez le programme dans l'ordre des séances. Les dates exactes seront calculées au premier paiement de chaque apprenant ; la formule n'expire pas. Les mêmes jours et horaires peuvent se répéter d'une semaine à l'autre.</p>
    <div className={s.stack}>{offer.sessions.map((session,index)=><SessionForm key={index} session={session} index={index} count={offer.sessions.length} platform={offer.platform}
      remove={offer.sessions.length>2?()=>onChange({sessions:offer.sessions.filter((_,i)=>i!==index)}):undefined}
      onChange={patch=>onChange({sessions:offer.sessions.map((item,i)=>i===index?{...item,...patch}:item)})}/>)}</div>
    <div className={s.row}><button className={s.secondary} type="button" disabled={offer.sessions.length>=100} onClick={()=>onChange({sessions:[...offer.sessions,blankSession(offer.sessions.at(-1))]})}><Plus/>Ajouter une séance</button>
      {remove&&<button className={s.danger} type="button" onClick={remove}><Trash2/>Retirer ce brouillon de formule</button>}</div>
    <label className={s.checkbox}><input type="checkbox" checked={offer.active} onChange={e=>onChange({active:e.target.checked})}/>Activer pour les nouvelles inscriptions</label>
    <small>Une nouvelle version ne modifie pas les inscriptions existantes. Les reports exigent l'accord de l'apprenant depuis le suivi.</small>
  </article>;
}
function OfferEditor({courseId}:{courseId:string}) {
  const [offers,setOffers]=useState<Offer[]|null>(null),[editable,setEditable]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false);
  const lock=useRef(false);
  const load=useCallback(async(signal?:AbortSignal)=>{
    setError("");
    try{
      const data=await request<{offers:Offer[];owner:boolean;editable?:boolean;enabled?:boolean}>(API+"/offers?courseId="+encodeURIComponent(courseId)+"&manage=1",{signal});
      if(data.enabled===false)throw Error("Fortia Protection n’est pas encore activé sur cet environnement.");
      if(!data.owner)throw Error("Vous ne pouvez pas gérer les formules de cette formation.");
      if(signal?.aborted)return;
      setOffers(Array.isArray(data.offers)?data.offers:[]);setEditable(data.editable!==false);setDirty(false);
    }catch(cause){if(!signal?.aborted)setError((cause as Error).message);}
  },[courseId]);
  useEffect(()=>{const ctrl=new AbortController(); void load(ctrl.signal);return()=>ctrl.abort();},[load]);
  useEffect(()=>{if(!dirty)return;const warn=(ev:BeforeUnloadEvent)=>{ev.preventDefault();ev.returnValue="";};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[dirty]);
  function change(next:Offer[]){setOffers(next);setDirty(true);setNotice("");}
  async function save(){
    if(!offers||lock.current||!editable||!dirty)return;
    for(const offer of offers){const invalid=validateOffer(offer);if(invalid){setError(modeLabel[offer.mode]+" — "+invalid);return;}}
    setError("");setNotice("");lock.current=true;setBusy(true);
    try{await request(API+"/offers",{method:"PUT",body:JSON.stringify({courseId,offers:offers.map(toOfferPayload)})});setDirty(false);setNotice("Les formules ont été enregistrées. Les inscriptions existantes sont inchangées.");await load();}
    catch(cause){setError((cause as Error).message);}finally{lock.current=false;setBusy(false);}
  }
  if(!offers)return <section className={s.panel}>{error?<><p className={s.alert} role="alert">{error}</p><button type="button" className={s.secondary} onClick={()=>void load()}>Réessayer</button></>:<p role="status"><Loader2 className="motion-safe:animate-spin"/> Chargement des formules…</p>}</section>;
  return <section className={s.panel} aria-label="Formules tarifaires">
    <div><h2>Formules tarifaires</h2><p>Une seule formation, des modalités et tarifs distincts.</p></div>
    <article className={s.session}><div className={s.spread}><h3>À votre rythme</h3><span className={s.pill}>Formule de base</span></div>
      <p>Vidéos, PDF, exercices et quiz. Le prix, les leçons et l'attestation continuent d'être gérés depuis le Studio, comme auparavant.</p>
      <a href={"/instructor/studio?course="+encodeURIComponent(courseId)} className={s.secondary}>Modifier le programme de base</a></article>
    {!editable&&<p role="status" className={s.info}>Publication des formules indisponible. Un centre actif, un compte vérifié et une formation non suspendue sont requis.</p>}
    <fieldset disabled={busy||!editable} className={s.stack}>
      {offers.map((offer,index)=><OfferForm key={offer.mode} offer={offer} remove={!offer.id?()=>change(offers.filter((_,i)=>i!==index)):undefined} onChange={patch=>change(offers.map((item,i)=>i===index?{...item,...patch}:item))}/>)}
      <div className={s.row}>{(["live","hybrid"] as AccompanimentMode[]).filter(mode=>!offers.some(o=>o.mode===mode)).map(mode=><button key={mode} type="button" className={s.secondary} onClick={()=>change([...offers,blankOffer(mode)])}><Plus/>Ajouter : {modeLabel[mode]}</button>)}</div>
      <button type="button" className={s.primary} disabled={!dirty||busy||!editable} onClick={()=>void save()}>{busy?<Loader2 className="motion-safe:animate-spin"/>:<CheckCircle2/>} Enregistrer les formules</button>
    </fieldset>
    {dirty&&<small>Modifications non enregistrées. Les liens sont envoyés au serveur uniquement à l'enregistrement.</small>}
    {error&&<p role="alert" className={s.alert}>{error}</p>}
    {notice&&<p role="status" className={s.result}>{notice}</p>}
  </section>;
}
function Progress({enrollment}:{enrollment:EnrollmentView}){
  const confirmed=enrollment.sessions.filter(item=>(item.teacherConfirmedAt&&item.learnerConfirmedAt)||item.autoConfirmedAt).length;
  const value=Number.isFinite(enrollment.progress)?Math.min(100,Math.max(0,enrollment.progress)):0;
  return <div className={s.stack}><div className={s.spread}><strong>Progression vérifiée</strong><strong>{value} %</strong></div><progress aria-label="Progression vérifiée" value={value} max={100}/><small>{enrollment.role==="pendingTeacher"?"Progression du dossier avant reprise.":confirmed+"/"+enrollment.sessions.length+" séances validées. Confirmation des deux parties ou examen selon Fortia Protection."}</small></div>;
}
function SessionManager({session,enrollment,update}:{session:SessionView;enrollment:EnrollmentView;update:(data:Record<string,unknown>)=>Promise<void>}){
  const [evidence,setEvidence]=useState(""),[reason,setReason]=useState(""),[reasonCode,setReasonCode]=useState("indisponibilite"),[startAt,setStartAt]=useState(session.startAt),[endAt,setEndAt]=useState(session.endAt),[meetingUrl,setMeetingUrl]=useState(""),[editing,setEditing]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const lock=useRef(false);
  const status=(session.teacherConfirmedAt&&session.learnerConfirmedAt)||session.autoConfirmedAt?"Validée":session.teacherConfirmedAt?"En attente de l'apprenant":session.learnerConfirmedAt?"En attente du formateur":session.proposal?"Report proposé":"Planifiée";
  const frozen=["disputed","cancelled","completed","reassignment_pending"].includes(enrollment.status);
  const funded=enrollment.installments.some(part=>part.number===session.installment&&part.status==="reserved");
  const earlierValidated=enrollment.sessions.slice(0,enrollment.sessions.findIndex(item=>item.id===session.id)).every(item=>Boolean((item.teacherConfirmedAt&&item.learnerConfirmedAt)||item.autoConfirmedAt));
  const canReport=earlierValidated&&!frozen&&enrollment.scheduleConfirmed!==false&&!session.teacherConfirmedAt&&!session.autoConfirmedAt&&!session.proposal&&funded&&Date.parse(session.endAt)<=Date.now();
  const canReschedule=enrollment.status==="active"&&enrollment.scheduleConfirmed!==false&&!session.teacherConfirmedAt&&!session.learnerConfirmedAt&&!session.autoConfirmedAt;
  const goodLink=Boolean(session.meetingUrl&&validMeetingLink(session.meetingUrl,enrollment.platform));
  async function perform(data:Record<string,unknown>){
    if(lock.current)return;lock.current=true;setBusy(true);setError("");
    try{await update(data);setEditing(false);setReason("");setReasonCode("indisponibilite");setMeetingUrl("");setEvidence("");}
    catch(cause){setError((cause as Error).message);}finally{lock.current=false;setBusy(false);}
  }
  return <article className={s.session} data-frozen={frozen}>
    <div className={s.spread}><h3>{session.title}</h3><span className={s.pill} data-status={status==="Validée"?"completed":"pending"}>{status}</span></div><p>{session.objective}</p>
    <div className={s.row}><span className={s.pill}><CalendarClock/>{enrollment.scheduleConfirmed===false?"Prévision : ":""}{localDateLabel(session.startAt)} – {localDateLabel(session.endAt)} ({localZone()})</span><span className={s.pill}>Tranche {session.installment}</span></div>
    {goodLink&&<a href={session.meetingUrl} target="_blank" rel="noopener noreferrer" className={s.secondary}><ExternalLink/>Ouvrir la visioconférence</a>}
    {session.proposal&&<div className={s.info}><strong>Report en attente d'accord</strong><p>{localDateLabel(session.proposal.startAt)} – {localDateLabel(session.proposal.endAt)} ({localZone()})</p><p>{session.proposal.reason}</p><small>Le calendrier actuel reste valable jusqu'à la décision de l'apprenant.</small></div>}
    {session.teacherConfirmedAt&&<p className={s.good}>Vous avez confirmé le {localDateLabel(session.teacherConfirmedAt)}.</p>}
    {session.learnerConfirmedAt&&<p className={s.good}>L'apprenant a confirmé le {localDateLabel(session.learnerConfirmedAt)}.</p>}
    {session.evidence&&<details><summary>Compte rendu transmis <ChevronDown/></summary><p>{session.evidence}</p></details>}
    {canReport&&<form className={s.stack} onSubmit={event=>{event.preventDefault();if(evidence.trim().length>=10)void perform({action:"teacher_confirm",sessionId:session.id,evidence:evidence.trim()});}}>
      <label>Compte rendu de la séance<textarea maxLength={4000} minLength={10} required value={evidence} onChange={e=>setEvidence(e.target.value)} placeholder="Présence, objectifs traités, exercices réalisés, justificatifs disponibles…"/></label>
      <small>Une confirmation ne constitue pas seule une preuve indépendante. Le paiement reste soumis à la validation ou à l'examen Fortia.</small>
      <button type="submit" className={s.primary} disabled={busy||evidence.trim().length<10}><ClipboardCheck/>Confirmer la séance réalisée</button>
    </form>}
    {!frozen&&!canReport&&!session.teacherConfirmedAt&&!session.autoConfirmedAt&&!session.proposal&&<small>{!earlierValidated?"Validez les séances précédentes avant de confirmer celle-ci.":funded?"La confirmation est disponible après la fin de la séance.":"La confirmation nécessite le paiement de la tranche."}</small>}
    {canReschedule&&!editing&&<button type="button" className={s.secondary} disabled={busy} onClick={()=>{setStartAt(session.proposal?.startAt||session.startAt);setEndAt(session.proposal?.endAt||session.endAt);setEditing(true);}}><CalendarClock/>{session.proposal?"Modifier la proposition":"Proposer un report"}</button>}
    {canReschedule&&editing&&<form className={s.stack} onSubmit={event=>{
      event.preventDefault();setError("");const start=Date.parse(startAt),end=Date.parse(endAt);
      if(!Number.isFinite(start)||!Number.isFinite(end)||start<Date.now()+30*60000||end-start!==session.durationMinutes*60000||reason.trim().length<5){setError("Choisissez une date au moins 30 minutes à l’avance, conservez la durée prévue et justifiez le report.");return;}
      if(meetingUrl.trim()&&!validMeetingLink(meetingUrl.trim(),enrollment.platform)){setError("Ce lien HTTPS n'est pas compatible avec la plateforme.");return;}
      void perform({action:"propose_reschedule",sessionId:session.id,startAt,endAt,reasonCode,reason:reason.trim(),...(meetingUrl.trim()?{meetingUrl:meetingUrl.trim()}:{})});
    }}>
      <p className={s.info}>L'apprenant doit accepter les nouvelles dates. {localZone()} est le fuseau de saisie.</p>
      <div className={s.grid}><DateField label="Nouveau début" value={startAt} onChange={value=>{setStartAt(value);setEndAt(value?new Date(Date.parse(value)+session.durationMinutes*60000).toISOString():"");}}/><div className={s.info}><strong>Fin prévue</strong><p>{localDateLabel(endAt)} ({localZone()})</p><small>Durée inchangée : {session.durationMinutes} min</small></div></div>
      <label>Cause du report<select value={reasonCode} onChange={e=>setReasonCode(e.target.value)}><option value="indisponibilite">Indisponibilité</option><option value="connexion">Problème de connexion</option><option value="electricite">Coupure d'électricité</option><option value="maladie">Maladie</option><option value="urgence">Urgence</option><option value="conflit_horaire">Conflit horaire</option><option value="demande_eleve">Demande de l'apprenant</option><option value="autre">Autre (préciser)</option></select></label>
      <label>Motif détaillé du report<textarea minLength={5} maxLength={2000} required rows={2} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      <label>Nouveau lien privé (facultatif)<input type="url" maxLength={2048} value={meetingUrl} onChange={e=>setMeetingUrl(e.target.value)} autoComplete="off" placeholder="https://..."/></label>
      <div className={s.row}><button type="button" className={s.secondary} disabled={busy} onClick={()=>setEditing(false)}>Annuler</button><button type="submit" className={s.primary} disabled={busy}>Soumettre le report</button></div>
    </form>}
    {error&&<p className={s.alert} role="alert">{error}</p>}
  </article>;
}
function EnrollmentManager({summary,onRemove}:{summary:EnrollmentView;onRemove:(id:string)=>void}){
  const [detail,setDetail]=useState<EnrollmentView|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[problem,setProblem]=useState(""),[reportOpen,setReportOpen]=useState(false);
  const reportLock=useRef(false),reassignLock=useRef(false);
  const load=async()=>{
    setBusy(true);setError("");
    try{const result=await request<{enrollment:EnrollmentView}>(API+"/enrollments/"+encodeURIComponent(summary.id));if(!["teacher","pendingTeacher"].includes(result.enrollment.role))throw Error("Accès réservé au formateur.");setDetail(result.enrollment);}
    catch(cause){setError((cause as Error).message);}finally{setBusy(false);}
  };
  const row=detail??summary;
  const update=async(data:Record<string,unknown>)=>{setNotice("");const result=await request<{enrollment:EnrollmentView}>(API+"/enrollments/"+encodeURIComponent(summary.id),{method:"POST",body:JSON.stringify(data)});if(!["teacher","pendingTeacher"].includes(result.enrollment.role))throw Error("Accès réservé au formateur.");setDetail(result.enrollment);setNotice("Le suivi a été mis à jour.");};
  async function decideReassignment(accept:boolean){
    if(reassignLock.current||row.role!=="pendingTeacher"||!row.dispute?.proposal?.proposedAt)return;
    reassignLock.current=true;setBusy(true);setError("");
    try{
      const result=await request<{enrollment:EnrollmentView|{id:string;status:"disputed"}}>(API+"/enrollments/"+encodeURIComponent(summary.id),{method:"POST",body:JSON.stringify({action:accept?"accept_reassignment":"decline_reassignment",proposalId:row.dispute.proposal.proposedAt})});
      if(!accept&&result.enrollment.id===summary.id&&result.enrollment.status==="disputed"){onRemove(summary.id);return;}
      if(!("role" in result.enrollment)||!["teacher","pendingTeacher"].includes(result.enrollment.role))throw Error("La proposition a changé. Actualisez la liste.");
      setDetail(result.enrollment);setNotice("Votre décision a été enregistrée.");
    }catch(cause){setError((cause as Error).message);}finally{reassignLock.current=false;setBusy(false);}
  }
  return <article className={s.panel}>
    <div className={s.spread}><div><h3>{row.courseTitle} · {row.title||modeLabel[row.mode]}</h3><p>Apprenant : {row.learnerName||"Dossier "+row.id.slice(0,8)}</p></div><span className={s.pill} data-status={row.status}>{enrollmentLabel[row.status]??row.status}</span></div>
    <Progress enrollment={row}/>{row.releasePolicy&&<small>Versement : {releaseLabel[row.releasePolicy]}</small>}
    {!detail&&<button className={s.secondary} type="button" disabled={busy} onClick={()=>void load()}>{busy?<Loader2 className="motion-safe:animate-spin"/>:<CalendarClock/>}Ouvrir le calendrier et le suivi</button>}
    {error&&<p className={s.alert} role="alert">{error}</p>}
    {detail&&<>
      <div className={s.row}><button type="button" className={s.secondary} disabled={busy} onClick={()=>void load()}>Actualiser le dossier</button><button type="button" className={s.secondary} onClick={()=>setDetail(null)}>Replier le calendrier</button></div>
      <p className={s.info}><strong>Fortia Protection · suivi financier de test</strong><br/>Les montants ci-dessous ne sont pas retirables. Aucun bouton ne déclenche un transfert réel.</p>
      <div className={s.grid}>{row.installments.map(part=><article key={part.number} className={s.installment}><small>Tranche {part.number}</small><strong className={s.amount}>{fcfa(part.amountFcfa)}</strong><span className={s.pill} data-status={part.status}>{installmentLabel[part.status]||part.status}</span></article>)}</div>
      {row.role==="pendingTeacher"&&!row.dispute?.proposal?.teacherAcceptedAt&&row.dispute?.proposal?.proposedAt&&<div className={s.row}><button type="button" className={s.primary} disabled={busy} onClick={()=>void decideReassignment(true)}>Accepter de reprendre la formation</button><button type="button" className={s.secondary} disabled={busy} onClick={()=>void decideReassignment(false)}>Refuser cette proposition</button></div>}
      {row.role==="pendingTeacher"&&<div className={s.info}><strong>Séances restant à assurer</strong><small>Les liens, messages et informations personnelles ne sont pas transmis avant acceptation.</small>{row.sessions.map(item=><p key={item.id}>{item.title} · {localDateLabel(item.startAt)} ({localZone()})</p>)}{row.dispute?.proposal?.teacherAcceptedAt&&<p>Votre accord est enregistré ; attente de la décision de l'apprenant.</p>}</div>}
      {row.role==="teacher"&&<div className={s.row}>{row.pedagogicalConversationId&&<Link className={s.secondary} href={"/messages?c="+encodeURIComponent(row.pedagogicalConversationId)}>Chat pédagogique</Link>}<Link className={s.secondary} href="/assistance">Assistance Fortia</Link></div>}
      {row.role==="teacher"&&["awaiting_payment","active","completed"].includes(row.status)&&!reportOpen&&<button type="button" className={s.secondary} onClick={()=>setReportOpen(true)}>Signaler un problème</button>}
      {row.role==="teacher"&&["awaiting_payment","active","completed"].includes(row.status)&&reportOpen&&<form className={s.stack} onSubmit={async event=>{event.preventDefault();if(reportLock.current||problem.trim().length<10)return;reportLock.current=true;setBusy(true);setError("");try{await update({action:"report_issue",reason:problem.trim()});setReportOpen(false);setProblem("");}catch(cause){setError((cause as Error).message);}finally{setBusy(false);reportLock.current=false;}}}><label>Décrivez le problème<textarea required minLength={10} maxLength={2000} value={problem} onChange={event=>setProblem(event.target.value)}/></label><p className={s.info}>Cette action ouvre un litige et bloque les décisions de versement en attente jusqu’à résolution.</p><div className={s.row}><button className={s.secondary} type="button" onClick={()=>setReportOpen(false)} disabled={busy}>Annuler</button><button className={s.danger} type="submit" disabled={busy||problem.trim().length<10}>Ouvrir le litige</button></div></form>}
      {row.status==="disputed"&&<p className={s.info}><ShieldCheck/>Un litige est ouvert. Les actions de confirmation et de report sont bloquées.</p>}
      {notice&&<p role="status" className={s.result}>{notice}</p>}
      <div className={s.stack}>{row.role==="teacher"&&row.sessions.map(item=><SessionManager key={item.id} session={item} enrollment={row} update={update}/>)}</div>
      {!!row.scheduleHistory?.length&&<details><summary>Historique des reports acceptés</summary><div className={s.stack}>{row.scheduleHistory.map((entry,index)=><div className={s.info} key={entry.sessionId+":"+index}><strong>{row.sessions.find(item=>item.id===entry.sessionId)?.title||"Séance"}</strong><p>{localDateLabel(entry.oldStartAt)} → {localDateLabel(entry.startAt)} ({localZone()})</p><p>{entry.reason}</p><small>Accepté le {localDateLabel(entry.changedAt)}</small></div>)}</div></details>}
    </>}
  </article>;
}
function Enrollments({courseId}:{courseId?:string}){
  const [rows,setRows]=useState<EnrollmentView[]|null>(null),[error,setError]=useState(""),[filter,setFilter]=useState<"all"|"open"|"closed">("open");
  const load=useCallback(async(signal?:AbortSignal)=>{setError("");try{const data=await request<{enrollments:EnrollmentView[]}>(API+"/enrollments",{signal});if(!signal?.aborted)setRows((data.enrollments||[]).filter(item=>["teacher","pendingTeacher"].includes(item.role)&&(!courseId||item.courseId===courseId)));}catch(cause){if(!signal?.aborted)setError((cause as Error).message);}},[courseId]);
  useEffect(()=>{const ctrl=new AbortController();void load(ctrl.signal);return()=>ctrl.abort();},[load]);
  const shown=rows?.filter(row=>filter==="all"||(filter==="closed")===(row.status==="completed"||row.status==="cancelled"));
  return <section className={s.stack} aria-label="Suivi des formations accompagnées">
    <div className={s.panel}><div className={s.spread}><div><h2>Suivi des apprenants</h2><p>Calendrier, confirmations et paiements protégés par dossier.</p></div><button className={s.secondary} type="button" onClick={()=>void load()}>Actualiser la liste</button></div>
      <label>Statut du dossier<select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}><option value="open">Dossiers ouverts</option><option value="closed">Dossiers terminés / annulés</option><option value="all">Tous les dossiers</option></select></label>
      {error&&<p role="alert" className={s.alert}>{error}</p>}{!rows&&!error&&<p role="status"><Loader2 className="motion-safe:animate-spin"/>Chargement…</p>}{rows&&shown?.length===0&&<p>Aucun dossier correspondant à ce statut.</p>}
    </div>{shown?.map(row=><EnrollmentManager key={row.id} summary={row} onRemove={id=>setRows(old=>old?.filter(item=>item.id!==id)??null)}/>)}
  </section>;
}
export function InstructorProtectionWorkspace({courseId}:{courseId?:string}){
  return <main className={s.scope}>
    <Link className={s.link} href="/professional?tab=courses"><ArrowLeft/>Retour à mes formations</Link>
    <header className={s.hero}><span className={s.eyebrow}><ShieldCheck className="inline"/> FORTIA PROTECTION · Formateur</span>
      <h1>{courseId?"Formules accompagnées":"Calendrier et suivi"}</h1><p>Proposez des séances en direct ou hybrides, suivez les validations de vos apprenants et conservez le calendrier convenu, sans recréer votre formation.</p>
      <div className={s.tabs}><Link className={s.secondary} href="/professional?tab=courses"><Video/>Mes formations</Link><Link className={s.secondary} href="/instructor/protection"><CalendarClock/>Tous mes dossiers</Link></div>
    </header>{courseId&&<OfferEditor courseId={courseId}/>}<Enrollments courseId={courseId}/>
  </main>;
}
export default function InstructorProtectionPage({courseId}:{courseId?:string}){
  const {isUserLoggedIn,userProfile,sessionChecking}=useAuth();
  if(sessionChecking)return <main className={s.scope}><p role="status">Vérification du compte…</p></main>;
  if(!isUserLoggedIn||!userProfile?.id)return <main className={s.scope}><p>Connectez-vous au compte formateur pour gérer les formules.</p><Link href="/login" className={s.primary}>Se connecter</Link></main>;
  return <InstructorProtectionWorkspace key={userProfile.id+":"+(courseId||"all")} courseId={courseId}/>;
}
