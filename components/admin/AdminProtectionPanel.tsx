"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarClock, CheckCircle2, Headphones, RefreshCw, ShieldCheck } from "lucide-react";
import styles from "./AdminProtectionPanel.module.css";
import {InternalSandboxControl} from "./InternalSandboxControl";

type Installment = { number: number; amountFcfa: number; status: string; releasedFcfa?: number; refundedFcfa?: number; feeFcfa?: number };
type Session = {
  id: string; title: string; objective: string; startAt: string; endAt: string;
  teacherConfirmedAt?: string | null; learnerConfirmedAt?: string | null; autoConfirmedAt?: string | null;
  evidence?: string | null; evidenceVerifiedAt?: string | null; installment: number;
};
type Proposal = {
  decision: "resume" | "refund" | "reassign"; reason: string; refundFcfa?: number | null;
  newTeacherId?: string | null; proposedBy?: string; proposedAt?: string; approvedBy?: string; approvedAt?: string; learnerAcceptedAt?: string; teacherAcceptedAt?: string; newTeacherName?: string;
};
type Dispute = {
  reason: string; openedAt: string; openedBy?: string; sessionId?: string | null;
  proposal?: Proposal | null; resolvedAt?: string | null; resolution?: string | null;
};
type Enrollment = {
  id: string; courseTitle: string; learnerId: string; teacherId: string;
  learnerName?: string; teacherName?: string; mode: string; totalFcfa: number; progress: number;
  status: string; installments: Installment[]; sessions: Session[]; dispute?: Dispute | null;
  refundableMinFcfa?: number; refundableMaxFcfa?: number;
  audit?: {action:string; actor:string; createdAt:string; detail?:Record<string,unknown>}[];
  eligibleTeachers?: {id:string;name:string;centerName?:string}[];
};
type AdminData = {
  enrollments: Enrollment[];
  adminId?: string;
  currentAdminId?: string;
  totalCount?: number;
  hasMore?: boolean;
  enabled?: boolean;
  sandboxEnabled?: boolean;
  canDecide?: boolean;
  eligibleTeachers?: {id: string; name: string}[];
};
type Decision = Proposal["decision"];
type Update = {id: string; action: string; sessionId?: string; reason?: string; decision?: Decision; refundFcfa?: number; newTeacherId?: string; proposalId?: string};
type Prompt = {payload: Update; label: string};
const currency = (value: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value) + " FCFA";
const date = (value?: string | null) => value ? new Date(value).toLocaleString("fr-FR",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Lome"}) + " (UTC)" : "—";
const labels: Record<string,string> = {pending:"À financer", awaiting_payment:"À financer", pending_payment:"À financer", active:"En cours", funded:"Réservée", reserved:"Réservée", held:"Réservée", disputed:"Contestée", frozen:"Gelée", released:"Validée (test)", paid:"Payée (test)", completed:"Terminée", cancelled:"Annulée", refunded:"Remboursée (test)", partially_refunded:"Remboursée partiellement (test)", awaiting_reassignment:"Réaffectation à confirmer", reassignment_pending:"Réaffectation à confirmer", settled:"Soldée (test)", approved:"Validée", unpaid:"À payer"};
const statusLabel = (status: string) => labels[status] || status.replaceAll("_", " ");
const decisionLabel: Record<Decision,string> = {resume:"Poursuivre / compléter la formation",refund:"Remboursement",reassign:"Proposer un autre formateur"};
async function request(payload?: Update, id?: string): Promise<AdminData> {
  const token = localStorage.getItem("fortia_admin_token");
  const res = await fetch("/api/admin/protection"+(!payload&&id?"?id="+encodeURIComponent(id):""), {
    method: payload ? "POST" : "GET", cache: "no-store",
    headers: {...(token? {Authorization: "Bearer " + token}:{}), ...(payload?{"Content-Type":"application/json","x-fortia":"protection"}:{})},
    ...(payload? {body: JSON.stringify(payload)}:{})
  });
  const data = await res.json().catch(()=>null);
  if(!res.ok) throw new Error(typeof data?.error==="string"?data.error:data?.error?.message||"Dossier indisponible.");
  return data as AdminData;
}
function isDisputed(e: Enrollment) {return !!e.dispute && !e.dispute.resolvedAt;}
function reservedAmount(i: Installment) { return ["funded","reserved","held","disputed","frozen"].includes(i.status) ? Math.max(0,i.amountFcfa-(i.releasedFcfa||0)-(i.refundedFcfa||0)) : 0; }
function validAmount(value: string, min: number, max: number) { return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value)>=min && Number(value)<=max; }

export function AdminProtectionPanel({canWrite}: {canWrite:boolean}) {
  const [data,setData] = useState<AdminData|null>(null);
  const [actor,setActor] = useState("");
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState("");
  const [message,setMessage] = useState("");
  const [filter,setFilter] = useState("all");
  const [selected,setSelected] = useState<string|null>(null);
  const [search,setSearch]=useState("");
  const [activeSearch,setActiveSearch]=useState("");
  const [decision,setDecision] = useState<Decision>("resume");
  const [reason,setReason] = useState("");
  const [refund,setRefund] = useState("");
  const [teacher,setTeacher] = useState("");
  const [evidenceSession,setEvidenceSession] = useState("");
  const [evidenceReason,setEvidenceReason] = useState("");
  const [prompt,setPrompt] = useState<Prompt|null>(null);
  const [rejectReason,setRejectReason]=useState("");
  const load = useCallback(async () => {
    setBusy(true);setError("");
    try {setData(await request(undefined,activeSearch));}
    catch(err){setData(null);setError(err instanceof Error?err.message:"Chargement impossible.");}
    finally {setBusy(false);}
  },[activeSearch]);
  useEffect(()=>{
    let active=true;
    void load();
    const token=localStorage.getItem("fortia_admin_token");
    fetch("/api/admin/session",{cache:"no-store",headers:token?{Authorization:"Bearer "+token}:undefined}).then(r=>r.json()).then(v=>{if(active&&v.isAdmin)setActor(String(v.admin?.id||""));}).catch(()=>{});
    return ()=>{active=false;};
  },[load]);
  const records = data?.enrollments || [];
  const canDecide = canWrite && data?.enabled!==false && data?.sandboxEnabled!==false && (data?.canDecide!==false) && !!actor;
  const enrollment = records.find(e=>e.id===selected);
  const visible = records.filter(e=>filter==="all"||(filter==="dispute"&&isDisputed(e))||(filter==="evidence"&&e.sessions.some(s=>s.teacherConfirmedAt&&!s.evidenceVerifiedAt&&!s.learnerConfirmedAt&&!s.autoConfirmedAt)));
  const teachers=enrollment?.eligibleTeachers||data?.eligibleTeachers||[];
  const reserved = enrollment?.installments.reduce((sum,i)=>sum+reservedAmount(i),0) ?? 0;
  const refundMin=enrollment?.refundableMinFcfa??0;
  const refundMax=enrollment?.refundableMaxFcfa??reserved;
  function choose(id:string) {
    setSelected(id);setReason("");setRefund("");setTeacher("");setDecision("resume");
    setEvidenceSession("");setEvidenceReason("");setRejectReason("");setPrompt(null);setMessage("");setError("");
  }
  function propose() {
    if(!enrollment || !canDecide || reason.trim().length<10)return;
    const payload:Update={id:enrollment.id,action:"propose_resolution",decision,reason:reason.trim()};
    if(decision==="refund") {
      if(!validAmount(refund,refundMin,refundMax)) return;
      payload.refundFcfa=Number(refund);
    }
    if(decision==="reassign"){
      if(!teacher.trim()||teacher===enrollment.teacherId)return;
      payload.newTeacherId=teacher.trim();
    }
    setPrompt({payload,label:"Soumettre cette décision pour approbation indépendante"});
  }
  async function execute() {
    if(!prompt||!canDecide||busy)return;
    setBusy(true);setError("");setMessage("");
    try{
      await request(prompt.payload);
      setPrompt(null);setMessage("Action enregistrée. L’historique du dossier a été mis à jour.");
      setReason("");setEvidenceReason("");setEvidenceSession("");setRejectReason("");
      setData(await request(undefined,activeSearch));
    }catch(err){setError(err instanceof Error?err.message:"Action refusée.");}
    finally{setBusy(false);}
  }
  return <section className={styles.scope}>
    <header className={styles.hero}>
      <span className={styles.medallion}><ShieldCheck size={26}/></span>
      <div><h3>Fortia Protection</h3><p>Suivi des prestations et dossier financier sécurisé.</p></div>
      <span className={styles.badge}>Mode test uniquement</span>
    </header>
    <InternalSandboxControl onChanged={load}/>
    <p className={styles.notice}><AlertTriangle size={18}/>Les écritures de ce module sont simulées. Aucun fonds réel n’est encaissé ou versé et aucun solde Wallet réel n’est modifiable ici.</p>
    <div className={styles.actions}><Link className={styles.secondary} href="/admin/assistance"><Headphones size={18}/>Assistance clientèle</Link><button className={styles.secondary} disabled={busy} onClick={()=>void load()}><RefreshCw size={17}/>Actualiser</button></div>
    {error&&<p className={styles.error} role="alert">{error}</p>}
    {message&&<p className={styles.success} role="status">{message}</p>}
    {data?.enabled===false&&<p className={styles.notice}>Fortia Protection est désactivé. Aucun dossier n’est traité.</p>}
    {data?.enabled!==false&&data&&<>
      <div className={styles.stats}>
        <div><span>Inscriptions affichées</span><strong>{records.length}{!activeSearch&&data.totalCount!=null?" / "+data.totalCount:""}</strong></div>
        <div><span>Litiges ouverts</span><strong>{records.filter(isDisputed).length}</strong></div>
        <div><span>En attente de contrôle</span><strong>{records.filter(e=>e.sessions.some(s=>s.teacherConfirmedAt&&!s.evidenceVerifiedAt&&!s.learnerConfirmedAt&&!s.autoConfirmedAt)).length}</strong></div>
        <div><span>Réserves simulées</span><strong>{currency(records.flatMap(e=>e.installments).reduce((n,i)=>n+reservedAmount(i),0))}</strong></div>
      </div>
      <div className={styles.card}><h4>Dossiers de formation</h4>
        <form className={styles.form} onSubmit={e=>{e.preventDefault();if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(search.trim())){setError("Saisissez un identifiant de dossier valide.");return;}setSelected(null);setFilter("all");setActiveSearch(search.trim());}}>
          <label>Rechercher par identifiant de dossier<input type="search" placeholder="Identifiant du dossier" value={search} onChange={e=>setSearch(e.target.value)} maxLength={36}/></label>
          <div className={styles.actions}><button type="submit" className={styles.secondary} disabled={busy||!search.trim()}>Rechercher</button>{activeSearch&&<button type="button" className={styles.secondary} disabled={busy} onClick={()=>{setSearch("");setSelected(null);setActiveSearch("");}}>Afficher tous les dossiers récents</button>}</div>
        </form>
        {data.hasMore&&<p className={styles.notice}>Les 150 dossiers prioritaires et récents sont affichés. Recherchez un autre dossier par son identifiant.</p>}
        <div className={styles.filters}>{[["all","Tous"],["dispute","Litiges"],["evidence","Preuves à examiner"]].map(([key,label])=><button className={styles.secondary} aria-pressed={key===filter} disabled={busy} key={key} onClick={()=>setFilter(key)}>{label}</button>)}</div>
        {visible.length===0?<p className={styles.muted}>Aucun dossier dans cette vue.</p>:<ul className={styles.list}>{visible.map(record=><li key={record.id}><button type="button" aria-pressed={selected===record.id} onClick={()=>choose(record.id)} disabled={busy}><span><strong>{record.courseTitle}</strong><small>{record.mode==="hybrid"?"Hybride":"En direct"} · {statusLabel(record.status)}</small></span><span>{currency(record.totalFcfa)}<small>{record.progress} %</small></span></button></li>)}</ul>}
      </div>
      {enrollment&&<article className={styles.card}>
        <h4>{enrollment.courseTitle}</h4>
        <p className={styles.muted}>Dossier {enrollment.id}</p>
        <div className={styles.stats}><div><span>Élève</span><strong>{enrollment.learnerName||enrollment.learnerId}</strong></div><div><span>Formateur</span><strong>{enrollment.teacherName||enrollment.teacherId}</strong></div><div><span>Progression réelle</span><strong>{enrollment.progress} %</strong><progress max={100} value={enrollment.progress} aria-label="Progression"/></div><div><span>État</span><strong>{statusLabel(enrollment.status)}</strong></div></div>
        <h5>Tranches simulées</h5>
        <ul className={styles.rows}>{enrollment.installments.map(i=><li key={i.number}><span>Tranche {i.number} · {statusLabel(i.status)}<small style={{display:"block"}}>Réservé : {currency(reservedAmount(i))} · validé : {currency(i.releasedFcfa||0)} · remboursé : {currency(i.refundedFcfa||0)} · frais : {currency(i.feeFcfa||0)}</small></span><strong>{currency(i.amountFcfa)}</strong></li>)}</ul>
        <h5><CalendarClock size={17}/>Séances et preuves</h5>
        <p className={styles.muted}>Les heures sont affichées en UTC (Lomé).</p>
        {enrollment.sessions.map(s=><div className={styles.session} key={s.id}>
          <strong>{s.title}</strong><span>{date(s.startAt)} à {date(s.endAt)}</span><p>{s.objective}</p>
          <p>Formateur : {date(s.teacherConfirmedAt)} · Élève : {date(s.learnerConfirmedAt)}{s.autoConfirmedAt?" · Validation automatique : "+date(s.autoConfirmedAt):""}</p>
          {s.evidence&&<blockquote>{s.evidence}</blockquote>}
          {s.evidenceVerifiedAt&&<p className={styles.success}><CheckCircle2 size={16}/>Preuve examinée : {date(s.evidenceVerifiedAt)}</p>}
          {canDecide&&enrollment.status==="active"&&!isDisputed(enrollment)&&s.teacherConfirmedAt&&s.evidence&&!s.evidenceVerifiedAt&&!s.learnerConfirmedAt&&!s.autoConfirmedAt&&<button className={styles.secondary} disabled={busy} onClick={()=>{setEvidenceSession(s.id);setEvidenceReason("");}}>Examiner la preuve</button>}
          {evidenceSession===s.id&&<div className={styles.form}><label>Motif de vérification<textarea value={evidenceReason} onChange={e=>setEvidenceReason(e.target.value)} rows={3} maxLength={2000}/></label><p className={styles.muted}>Vérifiez les pièces et la réalité de la prestation. Une déclaration seule ne suffit pas.</p><button className={styles.primary} disabled={busy||evidenceReason.trim().length<10} onClick={()=>setPrompt({label:"Enregistrer la vérification de la preuve",payload:{id:enrollment.id,action:"verify_evidence",sessionId:s.id,reason:evidenceReason.trim()}})}>Soumettre la vérification</button></div>}
        </div>)}
        {enrollment.dispute&&<div className={styles.dispute}>
          <h5><AlertTriangle size={18}/> {isDisputed(enrollment)?"Litige ouvert":"Litige résolu"}</h5>
          <p>{enrollment.dispute.reason}</p><small>Ouvert le {date(enrollment.dispute.openedAt)}</small>
          <Link className={styles.secondary} href={"/admin/assistance?enrollmentId="+encodeURIComponent(enrollment.id)}>Consulter les échanges d'assistance</Link>
          {enrollment.dispute.resolvedAt&&<p>Résolution : {String(enrollment.dispute.resolution||"enregistrée")} · {date(enrollment.dispute.resolvedAt)}</p>}
          {isDisputed(enrollment)&&enrollment.dispute.proposal?<div className={styles.form}>
            <strong>Proposition à contrôler : {decisionLabel[enrollment.dispute.proposal.decision]}</strong><p>{enrollment.dispute.proposal.reason}</p>
            {enrollment.dispute.proposal.refundFcfa!=null&&<p>Remboursement simulé : {currency(enrollment.dispute.proposal.refundFcfa)}</p>}
            {enrollment.dispute.proposal.newTeacherId&&<p>Formateur proposé : {enrollment.dispute.proposal.newTeacherName||enrollment.dispute.proposal.newTeacherId}</p>}
            <p className={styles.muted}>Une deuxième personne habilitée doit approuver cette proposition. Le serveur vérifie son identité.</p>
            {enrollment.dispute.proposal.approvedAt?<p className={styles.success}>Décision approuvée · {date(enrollment.dispute.proposal.approvedAt)}{enrollment.dispute.proposal.decision==="reassign"&&(" · Élève : "+(enrollment.dispute.proposal.learnerAcceptedAt?"accord donné":"en attente")+" · Formateur : "+(enrollment.dispute.proposal.teacherAcceptedAt?"accord donné":"en attente"))}</p>:<button className={styles.primary} disabled={!canDecide||busy||actor===enrollment.dispute.proposal.proposedBy||!enrollment.dispute.proposal.proposedAt} onClick={()=>setPrompt({label:"Approuver la décision en qualité de deuxième administrateur",payload:{id:enrollment.id,action:"approve_resolution",proposalId:enrollment.dispute?.proposal?.proposedAt}})}>Approuver la proposition</button>}
            {!enrollment.dispute.proposal.approvedAt&&canDecide&&actor!==enrollment.dispute.proposal.proposedBy&&<div className={styles.form}><label>Motif du refus<textarea rows={3} maxLength={2000} value={rejectReason} onChange={e=>setRejectReason(e.target.value)}/></label><button className={styles.secondary} disabled={busy||rejectReason.trim().length<5||!enrollment.dispute.proposal.proposedAt} onClick={()=>setPrompt({label:"Refuser la proposition (litige maintenu)",payload:{id:enrollment.id,action:"reject_resolution",reason:rejectReason.trim(),proposalId:enrollment.dispute?.proposal?.proposedAt}})}>Refuser la proposition</button></div>}
          </div>:isDisputed(enrollment)&&canDecide&&<div className={styles.form}>
            <h5>Proposer une résolution</h5>
            <label>Décision<select value={decision} onChange={e=>setDecision(e.target.value as Decision)}>{Object.entries(decisionLabel).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
            {decision==="refund"&&<label>Montant (FCFA) · de {currency(refundMin)} à {currency(refundMax)}<input inputMode="numeric" value={refund} onChange={e=>setRefund(e.target.value)}/></label>}
            {decision==="reassign"&&<label>Formateur qualifié{teachers.length?<select value={teacher} onChange={e=>setTeacher(e.target.value)}><option value="">Sélectionner</option>{teachers.filter(t=>t.id!==enrollment.teacherId).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>:<span className={styles.muted}>Aucun autre formateur qualifié disponible.</span>}</label>}
            <label>Motif détaillé (10 caractères minimum)<textarea rows={4} maxLength={4000} value={reason} onChange={e=>setReason(e.target.value)}/></label>
            <button className={styles.primary} disabled={busy||reason.trim().length<10||(decision==="refund"&&!validAmount(refund,refundMin,refundMax))||(decision==="reassign"&&(!teacher.trim()||teacher===enrollment.teacherId))} onClick={propose}>Vérifier la proposition</button>
          </div>}
        </div>}
        {!!enrollment.audit?.length&&<details className={styles.card}><summary>Historique journalisé ({enrollment.audit.length})</summary><ul className={styles.rows}>{enrollment.audit.map((event,i)=><li key={i}><span><strong>{event.action.replaceAll("_"," ")}</strong><small style={{display:"block"}}>{date(event.createdAt)} · {event.actor}</small>{event.detail&&<pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",fontSize:".78rem"}}>{JSON.stringify(event.detail,null,2)}</pre>}</span></li>)}</ul></details>}
      </article>}
    </>}
    {busy&&<p role="status">Chargement…</p>}
    {prompt&&<div role="group" aria-label="Confirmation administrative" className={styles.confirm}><h4>{prompt.label} ?</h4><p>Cette opération est journalisée. Les fonds réels ne sont pas affectés.</p><div className={styles.actions}><button className={styles.secondary} disabled={busy} onClick={()=>setPrompt(null)}>Annuler</button><button className={styles.primary} disabled={busy||!canDecide} onClick={()=>void execute()}>Confirmer</button></div></div>}
  </section>;
}
