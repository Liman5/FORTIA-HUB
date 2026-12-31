"use client";

import Link from "next/link";
import {useEffect,useRef,useState,type ReactNode} from "react";
import {ArrowLeft,BookOpen,CalendarDays,CheckCircle2,ChevronRight,Clock3,ExternalLink,Headphones,MessageSquare,ShieldAlert,ShieldCheck,Video,Wallet} from "lucide-react";
import {useAuth} from "@/lib/store/domains/contexts";
import {courseDetailHref,courseLearnHref} from "@/lib/data/courseLearnLink";
import {amountLabel,assistanceHref,canConfirm,detailRoute,enrollmentApi,enrollmentLabel,formatEventDate,formatSessionDate,hasConfirmedSession,hasOpenDispute,installmentLabel,meetingFor,modeLabel,nextPayable,platformLabel,progressValue,ProtectionRequestError,protectionRequest,protectionRoute,weeklySchedule,type Enrollment,type LearnerAction,type Session} from "./protectionClient";
import s from "./Protection.module.css";

function Back({href=protectionRoute,label="Mes formations accompagnées"}:{href?:string;label?:string}) {
  return <div><Link className={s.secondary} href={href}><ArrowLeft className={s.icon} aria-hidden="true"/>{label}</Link></div>;
}
function Progress({enrollment}:{enrollment:Enrollment}) {
  const progress=progressValue(enrollment.progress);
  const label=enrollment.mode==="hybrid"?"Progression des séances accompagnées":"Progression du parcours";
  return <div className={s.progress}>
    <div className={s.headingRow}><span>{label}</span><strong>{progress} %</strong></div>
    <progress value={progress} max={100} aria-label={label}/>
    <p className={s.fine}>{enrollment.sessions.filter(hasConfirmedSession).length} sur {enrollment.sessions.length} séances validées.
      {Number.isFinite(enrollment.mutualProgress) && <> confirmations conjointes : {progressValue(enrollment.mutualProgress)} %.</>}
      {enrollment.autoConfirmedCount>0 && <> {enrollment.autoConfirmedCount} validation(s) automatique(s).</>}</p>
    {enrollment.mode==="hybrid"&&Number.isFinite(enrollment.videoProgress)&&<>
      <div className={s.headingRow}><span>Progression des vidéos et supports</span><strong>{progressValue(enrollment.videoProgress!)} %</strong></div>
      <progress value={progressValue(enrollment.videoProgress!)} max={100} aria-label="Progression des vidéos et supports"/>
      <p className={s.fine}>Le parcours vidéo est comptabilisé séparément des séances validées.</p>
    </>}
  </div>;
}
function eligibleDispute(enrollment:Enrollment){
  return enrollment.role==="learner"&&enrollment.sandboxEnabled===true&&!hasOpenDispute(enrollment)&&["active","completed"].includes(enrollment.status)&&Boolean(enrollment.installments.find(i=>i.number===1&&["reserved","released"].includes(i.status)&&i.amountFcfa>0));
}
function EnrollmentBadge({enrollment}:{enrollment:Enrollment}) {
  return <span className={s.badge} data-tone={hasOpenDispute(enrollment)?"danger":enrollment.status==="completed"?"good":enrollment.status==="active"?"good":"warn"}>{enrollmentLabel(enrollment.status)}</span>;
}
function PrivateGate({destination,render}:{destination:string;render:(owner:string)=>ReactNode}) {
  const {sessionChecking,isUserLoggedIn,userProfile}=useAuth();
  const owner=isUserLoggedIn?userProfile?.id:"";
  if(sessionChecking) return <main className={s.page}><p className={s.notice} role="status">Vérification de votre compte…</p></main>;
  if(!owner) return <main className={s.page}><Back href="/library" label="Bibliothèque"/><section className={s.hero}><h1>Accès à votre parcours</h1><p className={s.muted}>Connectez-vous au compte qui a réservé la formation pour retrouver votre calendrier et vos confirmations.</p><Link href={"/login?"+new URLSearchParams({next:destination})} className={s.button}>Me connecter</Link></section></main>;
  return render(owner);
}
function RequestFailure({error,retry}:{error:string;retry:()=>void}) {
  return <div className={s.error} role="alert"><p>{error}</p><div><button type="button" onClick={retry} className={s.secondary}>Réessayer</button></div></div>;
}
export function ProtectionEnrollmentListPage() {
  return <PrivateGate destination={protectionRoute} render={owner=><EnrollmentList key={owner} owner={owner}/>}/>;
}
function EnrollmentList({owner}:{owner:string}) {
  const [state,setState]=useState<Enrollment[]|null>(null);
  const [failure,setFailure]=useState("");
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    const c=new AbortController();
    setState(null);setFailure("");
    protectionRequest<{enrollments:Enrollment[]}>(enrollmentApi,{signal:c.signal})
      .then(data=>{if(!c.signal.aborted) setState(data.enrollments.filter(e=>e.role==="learner"&&e.learnerId===owner));})
      .catch(error=>{if(!c.signal.aborted)setFailure(error instanceof Error?error.message:"Votre parcours est indisponible.");});
    return ()=>c.abort();
  },[owner,retry]);
  return <main className={s.page}>
    <Back href="/library" label="Bibliothèque"/>
    <section className={s.hero}><div className={s.brand}><ShieldCheck className={s.icon} aria-hidden="true"/> Fortia Protection</div><h1>Mes formations accompagnées</h1><p className={s.muted}>Retrouvez vos séances en direct, les validations du formateur, vos tranches et l'assistance.</p></section>
    {failure ? <RequestFailure error={failure} retry={()=>setRetry(n=>n+1)}/> :
    !state ? <p className={s.notice} role="status">Chargement des parcours…</p> :
    state.length===0 ? <section className={s.surface}><h2>Aucun parcours accompagné</h2><p className={s.muted}>Les formations réservées en direct ou hybrides apparaîtront ici.</p><Link href="/academy" className={s.button}>Explorer les formations</Link></section> :
    <section className={s.grid}>{state.map(enrollment=><article key={enrollment.id} className={s.summaryCard}>
      <div className={s.headingRow}><span className={s.badge}>{modeLabel(enrollment.mode)}</span><EnrollmentBadge enrollment={enrollment}/></div>
      <h2>{enrollment.courseTitle}</h2><p className={s.muted}>{enrollment.title}</p>
      <Progress enrollment={enrollment}/>
      <div className={s.buttonRow}><Link href={detailRoute(enrollment.id)} className={s.button} prefetch={false}>Ouvrir mon parcours <ChevronRight className={s.icon} aria-hidden="true"/></Link>
      {eligibleDispute(enrollment)&&<Link href={detailRoute(enrollment.id)+"?report=1"} className={s.danger} prefetch={false}><ShieldAlert className={s.icon} aria-hidden="true"/>Ouvrir un litige</Link>}
      {hasOpenDispute(enrollment)&&<Link href={assistanceHref(enrollment)} className={s.secondary}>Suivre mon litige</Link>}</div>
    </article>)}</section>}
  </main>;
}
export function ProtectionEnrollmentDetailPage({id}:{id:string}) {
  return <PrivateGate destination={detailRoute(id)} render={owner=><EnrollmentDetail key={owner+"-"+id} id={id} owner={owner}/>}/>;
}
type ConfirmSpec={action:LearnerAction;title:string;description:string};
type ReportSpec={sessionId?:string;title:string};
function EnrollmentDetail({id,owner}:{id:string;owner:string}) {
  const endpoint=enrollmentApi+"/"+encodeURIComponent(id);
  const [enrollment,setEnrollment]=useState<Enrollment|null>(null);
  const [failure,setFailure]=useState("");
  const [retry,setRetry]=useState(0);
  const [pending,setPending]=useState<ConfirmSpec|null>(null);
  const [report,setReport]=useState<ReportSpec|null>(null);
  const [reason,setReason]=useState("");
  const [actionError,setActionError]=useState("");
  const [success,setSuccess]=useState("");
  const [busy,setBusy]=useState(false);
  const flight=useRef(false);
  const reportLinkHandled=useRef(false);
  const live=useRef(true);
  const confirmationRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(pending||report){confirmationRef.current?.focus({preventScroll:true});confirmationRef.current?.scrollIntoView({block:"start",behavior:"auto"});}},[pending,report]);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  function validate(result:{enrollment:Enrollment}) {
    const value=result.enrollment;
    if(!value||value.id!==id||value.role!=="learner"||value.learnerId!==owner)
      throw new ProtectionRequestError(403,"Ce parcours n'est pas accessible à votre compte.");
    return value;
  }
  useEffect(()=>{
    const c=new AbortController();
    setFailure("");setEnrollment(null);
    protectionRequest<{enrollment:Enrollment}>(endpoint,{signal:c.signal})
      .then(data=>{if(!c.signal.aborted)setEnrollment(validate(data));})
      .catch(error=>{if(!c.signal.aborted)setFailure(error instanceof Error?error.message:"Impossible de charger la formation.");});
    return ()=>c.abort();
  },[id,owner,retry]);
  useEffect(()=>{
    if(!enrollment||reportLinkHandled.current)return;
    reportLinkHandled.current=true;
    if(new URLSearchParams(window.location.search).get("report")==="1"&&eligibleDispute(enrollment)){
      setReport({title:"Ouvrir un litige concernant la formation"});
    }
  },[enrollment]);
  async function perform(action:LearnerAction) {
    if(flight.current) return;
    flight.current=true;setBusy(true);setActionError("");setSuccess("");
    try{
      const result=await protectionRequest<{enrollment:Enrollment}>(endpoint,{body:action});
      if(!live.current) return;
      setEnrollment(validate(result));setPending(null);setReport(null);setReason("");
      setSuccess(action.action==="report_issue"?"Votre litige a été enregistré. Vous pouvez poursuivre avec l’assistance Fortia.":"Votre action a été enregistrée.");
    }catch(error){
      if(!live.current)return;
      const message=error instanceof Error?error.message:"L’action n’a pas pu être enregistrée.";
      if(error instanceof ProtectionRequestError&&[401,403,404].includes(error.status)){
        setEnrollment(null);setFailure(message);
      }else{setActionError(message);
        if(error instanceof ProtectionRequestError&&error.status===409&&["accept_reschedule","decline_reschedule","accept_reassignment","decline_reassignment"].includes(action.action)){setPending(null);setRetry(n=>n+1);}
      }
    }finally{flight.current=false;if(live.current)setBusy(false);}
  }
  function confirm(spec:ConfirmSpec){setPending(spec);setReport(null);setReason("");setActionError("");setSuccess("");}
  function openReport(spec:ReportSpec){setReport(spec);setPending(null);setReason("");setActionError("");setSuccess("");}
  function reset(){if(!busy){setPending(null);setReport(null);setReason("");setActionError("");}}
  if(!enrollment)return <main className={s.page}><Back/>{failure?<RequestFailure error={failure} retry={()=>setRetry(n=>n+1)}/>:<p role="status" className={s.notice}>Chargement du parcours…</p>}</main>;
  const disputed=hasOpenDispute(enrollment);
  const installment=nextPayable(enrollment);
  const dispute=enrollment.dispute;
  const reassignProposalId=dispute?.proposal?.proposedAt;
  const openIssue=disputed&&dispute;
  const canReport=eligibleDispute(enrollment);
  const firstSession=enrollment.sessions.find(session=>!hasConfirmedSession(session));
  const course={id:enrollment.courseId,slug:enrollment.courseSlug};
  const actionPanel=<>
    {actionError&&<div className={s.error} role="alert">{actionError}</div>}
    {success&&<div className={s.success} role="status">{success}</div>}
    {pending&&<section className={s.confirmBox} role="group" aria-label={pending.title}>
      <h3>{pending.title}</h3><p>{pending.description}</p><div className={s.buttonRow}>
        <button type="button" className={s.button} disabled={busy} onClick={()=>void perform(pending.action)}>{busy?"Enregistrement…":"Confirmer l'action"}</button>
        <button type="button" className={s.secondary} disabled={busy} onClick={reset}>Annuler</button>
      </div></section>}
    {report&&<form className={s.confirmBox} onSubmit={e=>{e.preventDefault();if(reason.trim().length>=10)void perform({action:"report_issue",...(report.sessionId?{sessionId:report.sessionId}:{}),reason:reason.trim()});}}>
      <h3>{report.title}</h3><p>Expliquez la difficulté rencontrée. La demande est examinée par l'assistance. Ne communiquez pas de mot de passe ni d'information bancaire.</p>
      <label htmlFor="protection-reason"><strong>Motif du litige</strong></label>
      <textarea className={s.textarea} id="protection-reason" required minLength={10} maxLength={2000} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/>
      <div className={s.buttonRow}><button className={s.danger} disabled={busy||reason.trim().length<10}>{busy?"Enregistrement…":"Déclarer le litige"}</button><button type="button" className={s.secondary} disabled={busy} onClick={reset}>Annuler</button></div>
    </form>}
  </>;
  // Shared confirmation box appears before action lists. Focus it so long calendars don't hide it.
  return <main className={s.page}>
    <Back/>
    <section className={s.hero}>
      <div className={s.headingRow}><div className={s.brand}><ShieldCheck className={s.icon} aria-hidden="true"/> Fortia Protection</div><EnrollmentBadge enrollment={enrollment}/></div>
      <h1>{enrollment.courseTitle}</h1><h2>{enrollment.title}</h2><p className={s.muted}>{enrollment.description}</p>
      <div className={s.meta}><div><Video className={s.icon} aria-hidden="true"/>{modeLabel(enrollment.mode)} · {platformLabel(enrollment.platform)}</div>{enrollment.teacherName&&<div>Formateur : {enrollment.teacherName}</div>}</div>
      <Progress enrollment={enrollment}/>
      <div className={s.buttonRow}>
        <Link className={s.secondary} href={courseDetailHref(course)}>Fiche formation</Link>
        {enrollment.hybridAccess===true&&enrollment.mode==="hybrid"&&<Link className={s.button} href={courseLearnHref(course)}><BookOpen className={s.icon} aria-hidden="true"/>Vidéos et supports</Link>}
        {enrollment.pedagogicalConversationId && <Link className={s.secondary} href={"/messages?"+new URLSearchParams({c:enrollment.pedagogicalConversationId})}><MessageSquare className={s.icon} aria-hidden="true"/>Chat pédagogique</Link>}
        <Link className={s.secondary} href={assistanceHref(enrollment)}><Headphones className={s.icon} aria-hidden="true"/>{disputed?"Suivre mon litige":"Assistance Fortia"}</Link>
        {canReport&&<button type="button" className={s.danger} disabled={busy||!!report} onClick={()=>openReport({title:"Ouvrir un litige concernant la formation"})}><ShieldAlert className={s.icon} aria-hidden="true"/>Ouvrir un litige</button>}
      </div>
    </section>
    {enrollment.sandbox===true&&<div className={s.warning}><strong>Mode test</strong><p>Ces montants et confirmations simulent le parcours. Aucun encaissement, versement ni retrait d'argent réel.</p></div>}
    <div ref={confirmationRef} tabIndex={-1} className={s.actionPanel}>{actionPanel}</div>
    {openIssue&&<section className={s.error} aria-label="Litige en cours">
      <strong>{enrollment.status==="reassignment_pending"?"Réaffectation proposée":"Litige en cours"}</strong>
      <p>{dispute.reason}</p>
      {dispute.proposal&&<>
        <p><strong>{dispute.proposal.decision==="reassign"?"Changement de formateur":dispute.proposal.decision==="refund"?"Proposition de remboursement":"Proposition de reprise"}</strong> : {dispute.proposal.reason}</p>
        {dispute.proposal.newTeacherName&&<p>Formateur proposé : {dispute.proposal.newTeacherName}</p>}
        {typeof dispute.proposal.refundFcfa==="number"&&<p>Montant proposé : {amountLabel(dispute.proposal.refundFcfa)}</p>}
      </>}
      {enrollment.status==="reassignment_pending"&&dispute.proposal?.learnerAcceptedAt&&<p>Votre accord a été enregistré. La réaffectation dépend encore des validations nécessaires.</p>}
      {enrollment.sandboxEnabled===true&&enrollment.status==="reassignment_pending"&&Boolean(dispute.proposal?.approvedAt)&&reassignProposalId&&!dispute.proposal?.learnerAcceptedAt&&<div className={s.buttonRow}>
        <button type="button" className={s.button} disabled={busy} onClick={()=>confirm({title:"Accepter le nouveau formateur",description:"Vous acceptez la réaffectation proposée. La reprise reste soumise à l'accord du formateur et aux règles de protection, sans double paiement.",action:{action:"accept_reassignment",proposalId:reassignProposalId}})}>Accepter la réaffectation</button>
        <button type="button" className={s.secondary} disabled={busy} onClick={()=>confirm({title:"Refuser la réaffectation",description:"L'assistance reprendra l'examen du litige.",action:{action:"decline_reassignment",proposalId:reassignProposalId}})}>Refuser</button>
      </div>}
      <Link className={s.secondary} href={assistanceHref(enrollment)}>Suivre mon dossier d'assistance</Link>
    </section>}
    {!openIssue&&dispute?.resolvedAt&&<details className={s.surface}><summary>Dernier dossier de litige résolu</summary><p>{dispute.reason}</p><p className={s.muted}>Clôturé le {formatEventDate(dispute.resolvedAt)}.</p>{dispute.resolution&&<p>Décision : {dispute.resolution==="refund"?"Remboursement":dispute.resolution==="reassign"?"Réaffectation":"Reprise de la formation"}.</p>}</details>}
    <div className={s.contentGrid+" "+s.stack}>
      <div className={s.stack}>
        <section className={s.surface}>
          <div className={s.headingRow}><h2 className={s.headingIcon}><CalendarDays className={s.icon} aria-hidden="true"/> Mon calendrier</h2><span className={s.badge}>{enrollment.sessions.length} séances</span></div>
          {enrollment.scheduleConfirmed!==true ? <p className={s.notice}>Le calendrier exact sera confirmé lors de la première réservation. Voici les horaires hebdomadaires acceptés.</p> :
            firstSession&&<p className={s.muted}>Prochaine étape : {firstSession.title}.</p>}
          <ol className={s.timeline}>
            {enrollment.sessions.map((session,index)=><SessionCard key={session.id} session={session} index={index} enrollment={enrollment} busy={busy} confirm={confirm} openReport={openReport} canReport={canReport}/>)}
          </ol>
        </section>

      </div>
      <aside className={s.summary+" "+s.stack}>
        <section className={s.surface}>
          <div className={s.headingRow}><h2 className={s.headingIcon}><Wallet className={s.icon} aria-hidden="true"/> Paiements par tranches</h2></div>
          <div className={s.headingRow}><span>Total accepté</span><strong className={s.price}>{amountLabel(enrollment.totalFcfa)}</strong></div>
          <dl className={s.amountDetails}><div><dt>Restant à régler</dt><dd>{amountLabel(enrollment.installments.filter(i=>i.status==="unpaid").reduce((sum,i)=>sum+i.amountFcfa,0))}</dd></div><div><dt>Réservé</dt><dd>{amountLabel(enrollment.installments.filter(i=>i.status==="reserved").reduce((sum,i)=>sum+Math.max(0,i.amountFcfa-i.releasedFcfa-i.refundedFcfa),0))}</dd></div></dl>
          <p className={s.muted}>{enrollment.releasePolicy==="completion"?"Libération à la fin de la formation, après validation.":"Libération par étape, après validation des séances correspondantes."} Le prix accepté est conservé.</p>
          {enrollment.installments.map(item=><article className={s.summaryCard} key={item.number}>
            <div className={s.headingRow}><h3>Tranche {item.number}</h3><span className={s.badge} data-tone={item.status==="released"?"good":item.status==="unpaid"?"warn":undefined}>{installmentLabel(item.status)}</span></div>
            <strong className={s.price}>{amountLabel(item.amountFcfa)}</strong>
            <dl className={s.amountDetails}>
              <div><dt>Libérée</dt><dd>{amountLabel(item.releasedFcfa)}</dd></div>
              <div><dt>Remboursée</dt><dd>{amountLabel(item.refundedFcfa)}</dd></div>
              {item.feeFcfa>0&&<div><dt>Commission incluse</dt><dd>{amountLabel(item.feeFcfa)}</dd></div>}
            </dl>
            {installment?.number===item.number&&<button type="button" className={s.button} disabled={busy} onClick={()=>confirm({title:"Réserver la tranche "+item.number,description:"Simulation de "+amountLabel(item.amountFcfa)+". Aucun argent réel ne sera débité.",action:{action:"sandbox_pay",installment:item.number}})}>Simuler le paiement</button>}
            {item.status==="unpaid"&&installment?.number!==item.number&&<p className={s.fine}>{enrollment.sandboxEnabled!==true?"Le paiement protégé réel n'est pas disponible.":disputed?"Paiement suspendu pendant le litige.":"Cette tranche n'est pas encore exigible."}</p>}
          </article>)}
          <p className={s.fine}>Les montants ci-dessus sont en FCFA. Fortia ne demande jamais un paiement direct au formateur pour libérer une tranche. Si un créneau à venir est dépassé, demandez un report avant de régler la tranche suivante.</p>
        </section>
      </aside>
    </div>
  </main>;
}
function SessionCard({session,index,enrollment,busy,confirm,openReport,canReport}:{session:Session;index:number;enrollment:Enrollment;busy:boolean;confirm:(spec:ConfirmSpec)=>void;openReport:(spec:ReportSpec)=>void;canReport:boolean}) {
  const confirmed=hasConfirmedSession(session),meeting=meetingFor(enrollment,session);
  const proposal=session.proposal;
  const status=confirmed?(session.autoConfirmedAt?"Validation automatique":"Validée ensemble"):session.teacherConfirmedAt?"À confirmer par vous":session.proposal?"Horaire proposé":"À réaliser";
  const editable=enrollment.sandboxEnabled===true&&enrollment.status==="active"&&!hasOpenDispute(enrollment)&&!confirmed;
  const history=enrollment.scheduleHistory?.filter(entry=>entry.sessionId===session.id)||[];
  return <li className={s.session} data-done={confirmed}>
    <div className={s.headingRow}><div className={s.sessionTitle}><span className={s.sessionNumber}>{index+1}</span><h3>{session.title}</h3></div><span className={s.badge} data-tone={confirmed?"good":session.teacherConfirmedAt?"warn":undefined}>{confirmed&&<CheckCircle2 className={s.icon} aria-hidden="true"/>}{status}</span></div>
    <div className={s.meta}>
      <div><Clock3 className={s.icon} aria-hidden="true"/>{enrollment.scheduleConfirmed?formatSessionDate(session.startAt,session.endAt,session.timezone):weeklySchedule(session)}</div>
      <div><Wallet className={s.icon} aria-hidden="true"/>Tranche {session.installment}</div>
    </div>
    <p>{session.objective}</p>
    {proposal&&<div className={s.warning}>
      <strong>Nouvel horaire proposé</strong><p>{formatSessionDate(proposal.startAt,proposal.endAt,session.timezone)}</p>
      <p>Motif : {proposal.reason}</p><p>Votre horaire accepté reste inchangé tant que vous n'avez pas accepté la proposition.</p>
      {editable&&<div className={s.buttonRow}>
        <button type="button" className={s.button} disabled={busy} onClick={()=>confirm({title:"Accepter le report",description:"Le nouveau créneau remplacera l'horaire accepté pour cette séance.",action:{action:"accept_reschedule",sessionId:session.id,proposalId:proposal.proposedAt}})}>Accepter le report</button>
        <button type="button" className={s.secondary} disabled={busy} onClick={()=>confirm({title:"Refuser le report",description:"Le créneau déjà accepté restera la référence.",action:{action:"decline_reschedule",sessionId:session.id,proposalId:proposal.proposedAt}})}>Refuser le report</button>
      </div>}
    </div>}
    {history.length>0&&<details className={s.details}><summary>Historique des reports ({history.length})</summary><ol>{history.map((entry,i)=><li key={entry.changedAt+i}><strong>Report accepté le {formatEventDate(entry.changedAt)}</strong><p className={s.muted}>Ancien créneau : {formatSessionDate(entry.oldStartAt,entry.oldEndAt,session.timezone)}</p><p>Nouveau créneau : {formatSessionDate(entry.startAt,entry.endAt,session.timezone)}</p><p>Motif : {entry.reason}</p></li>)}</ol></details>}
    {session.teacherConfirmedAt&&<div className={s.notice}><strong>Le formateur déclare la séance réalisée.</strong>
      <p>{formatEventDate(session.teacherConfirmedAt)}</p>
      {session.evidence&&<p className={s.evidence}>Justificatif : {session.evidence}</p>}
      {session.evidenceVerifiedAt&&<p>Justificatif examiné le {formatEventDate(session.evidenceVerifiedAt)}.</p>}
      {session.learnerConfirmedAt&&<p>Votre confirmation : {formatEventDate(session.learnerConfirmedAt)}.</p>}
      {session.autoConfirmedAt&&<p>Validation automatique : {formatEventDate(session.autoConfirmedAt)}.</p>}
      {!confirmed&&session.autoConfirmAfter&&<p>Fin du délai annoncé : {formatEventDate(session.autoConfirmAfter)}.</p>}
      {!confirmed&&<p>Sans réponse après la notification des justificatifs vérifiés, la validation automatique peut intervenir après 72 h si aucun litige n'est ouvert.</p>}
    </div>}
    <div className={s.buttonRow}>
      {meeting&&<a className={s.button} href={meeting} target="_blank" rel="noopener noreferrer"><Video className={s.icon} aria-hidden="true"/>Rejoindre la séance <ExternalLink className={s.icon} aria-hidden="true"/></a>}
      {canConfirm(enrollment,session)&&<button type="button" className={s.button} disabled={busy} onClick={()=>confirm({title:"Confirmer la séance",description:"Confirmez seulement si vous avez réellement reçu la prestation annoncée. Votre confirmation valide cette étape du parcours.",action:{action:"learner_confirm",sessionId:session.id}})}>Confirmer la séance reçue</button>}
      {canReport&&!confirmed&&enrollment.scheduleConfirmed&&<button type="button" className={s.secondary} disabled={busy} onClick={()=>openReport({sessionId:session.id,title:"Ouvrir un litige concernant cette séance"})}>Ouvrir un litige pour cette séance</button>}
    </div>
  </li>;
}
