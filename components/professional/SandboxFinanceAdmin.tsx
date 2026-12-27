"use client";

import { useEffect, useState, useRef } from "react";
import { FlaskConical, ShieldCheck, ReceiptText, Clock, AlertTriangle } from "lucide-react";
import { formatGatewayAmount, formatDisplayUsd } from "@/lib/data/currency";
import { useDisplayCurrency } from "@/lib/store/useDisplayCurrency";
import {
  sandboxActions, sandboxActionLabels, RESET_SIMULATION_CONFIRM,
  type SandboxAction, type SandboxFinanceResponse
} from "@/lib/data/sandboxFinance";
import s from "./Professional.module.css";

const reviewStatus:Record<string,string>={
  pending:"En attente de confirmation", blocked:"Bloqué", available:"Libéré", refunded:"Remboursé", succeeded:"Confirmé",
  failed:"Échoué", reconciliation:"À rapprocher", En_attente:"En attente de validation", Paye:"Payé", Rejete:"Refusé"
};
const fmtXof=(amount:number)=>amount.toLocaleString("fr-FR")+" FCFA fictifs";
function headers() {
  const token=typeof window==="undefined"?"":localStorage.getItem("fortia_admin_token")||"";
  return {"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})};
}
export function SandboxFinanceAdmin(){
  const {currency:displayCurrency}=useDisplayCurrency();
  const [data,setData]=useState<SandboxFinanceResponse|null>(null);
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState("");
  const [action,setAction]=useState<SandboxAction>("reset"),[amount,setAmount]=useState("0");
  const [confirmation,setConfirmation]=useState(""),[reason,setReason]=useState("");
  const pendingOperation=useRef<{fingerprint:string;id:string}|null>(null);
  async function load(scope=data?.scope||""){setBusy(true);try{
    const r=await fetch("/api/professional/sandbox"+(scope?"?professional="+encodeURIComponent(scope):""),{headers:headers(),cache:"no-store",credentials:"include"});
    const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Données indisponibles.");
    setData(j.data);
  }catch(e){setNotice(e instanceof Error?e.message:"Données indisponibles.")}finally{setBusy(false)}}
  useEffect(()=>{void load()},[]);
  async function submit(){
    const n=Number(amount);
    if(!Number.isSafeInteger(n)||n<0||n>1_000_000_000||reason.trim().length<4){setNotice("Saisissez un montant FCFA entier et un motif d’au moins quatre caractères.");return}
    if(action==="reset"&&confirmation!==RESET_SIMULATION_CONFIRM){setNotice("Confirmation de la simulation incorrecte.");return}
    if(action!=="reset"&&n===0){setNotice("Montant fictif supérieur à zéro requis.");return}
    setBusy(true);setNotice("");
    try{
      const payload={action,amount:n,reason:reason.trim(),...(data?.scope?{professionalId:data.scope}: {}),...(action==="reset"?{confirmation}: {})};
      const fingerprint=JSON.stringify(payload);
      if(!pendingOperation.current||pendingOperation.current.fingerprint!==fingerprint)pendingOperation.current={fingerprint,id:crypto.randomUUID()};
      const res=await fetch("/api/professional/sandbox",{method:"POST",headers:headers(),credentials:"include",body:JSON.stringify({operationId:pendingOperation.current.id,...payload})});
      const json=await res.json();if(!res.ok||!json.success)throw Error(json.error||"Action fictive refusée.");
      pendingOperation.current=null;
      if(data)setData({...data,state:json.data});
      setConfirmation("");setReason("");setNotice("Simulation enregistrée au journal. Aucun solde réel n’a été modifié.");
      await load();
    }catch(e){setNotice(e instanceof Error?e.message:"Opération fictive non confirmée.")}finally{setBusy(false)}
  }
  const cash=(usd:number)=>formatDisplayUsd(usd,{rate:data?.rate||600,showSecondaryUsd:false,displayCurrency});
  return <div className={s.scope} style={{paddingBottom:12}}>
    <section className={s.panel} style={{marginBottom:12}}>
      <h2><ShieldCheck size={20} style={{display:"inline"}}/> Contrôle financier et laboratoire de test</h2>
      <p>Direction uniquement. Les opérations enregistrées restent accessibles en lecture seule. Le bac à sable n’accorde aucun droit, ne modifie aucun portefeuille de vendeur et ne contacte aucun fournisseur de paiement.</p>
      <button type="button" className={s.pill} disabled={busy} onClick={()=>void load()}>Actualiser le contrôle</button>
      <p role="status">{busy?"Chargement…":notice}</p>
      {data&&<div className={s.stack}>
        <section className={s.panel}>
          <h2><AlertTriangle size={18} style={{display:"inline"}}/> Provenance des soldes existants</h2>
          <p>Paiements sandbox confirmés : {data.preview.paymentCounts.sandboxConfirmed} · Autres essais sandbox : {data.preview.paymentCounts.sandboxOther} · Paiements non classifiés : {data.preview.paymentCounts.unclassified}.</p>
          <p>{data.preview.demoStores} boutiques marquées démonstration : {cash(data.preview.demoRecordedMinorUsd/100)} enregistré(s).</p>
          <p>{data.preview.unclassifiedStores} autres boutiques : {cash(data.preview.unclassifiedRecordedMinorUsd/100)} enregistré(s).</p>
          <p><strong>Réinitialisation de ces données bloquée.</strong> Un fournisseur connecté ou une boutique de démonstration ne prouve pas qu’un solde enregistré est uniquement fictif. Le rapprochement doit être approuvé avant modification de l’historique.</p>
        </section>
        <section className={s.panel}>
          <h2><FlaskConical size={19} style={{display:"inline"}}/> Bac à sable financier (argent fictif)</h2>
          <p>Initialisez librement cette simulation, notamment à 0 FCFA. Ses mouvements sont séparés de toutes les ventes et tous les retraits existants.</p>
          <div className={s.row}><label>Contexte du bac à sable<select disabled={busy} value={data.scope||""} onChange={e=>{const scope=e.target.value;setConfirmation("");setReason("");pendingOperation.current=null;void load(scope)}}><option value="">Laboratoire global (administration uniquement)</option>{data.professionals.map(p=><option key={p.id} value={p.id}>{p.name} · compte professionnel</option>)}</select></label></div>
          {data.scope&&<p>Après initialisation explicite, ce professionnel verra une carte de simulation séparée dans son FORTIA Wallet, sans modification de ses soldes réels.</p>}
          <div className={s.metrics}>
            {([
              ["Disponible",data.state.available],["Retenue",data.state.held],["Bloqué",data.state.blocked],
              ["Retraits demandés",data.state.payoutPending],["Retraits validés",data.state.payoutPaid],["Remboursé",data.state.refunded]
            ] as [string,number][]).map(([label,v])=><div key={label} className={s.metric}><span>{label}</span><strong>{fmtXof(v)}</strong></div>)}
          </div>
          <form className={s.stack} onSubmit={e=>{e.preventDefault();void submit()}} style={{marginTop:14}}>
            <div className={s.row}>
              <label>Action fictive<select value={action} onChange={e=>{setAction(e.target.value as SandboxAction);setConfirmation("")}}>{sandboxActions.map(a=><option key={a} value={a}>{sandboxActionLabels[a]}</option>)}</select></label>
              <label>Montant en FCFA fictifs<input inputMode="numeric" type="number" min="0" max="1000000000" step="1" value={amount} onChange={e=>setAmount(e.target.value)} required/></label>
            </div>
            <div className={s.row}><label>Motif (journal de contrôle)<input value={reason} onChange={e=>setReason(e.target.value)} minLength={4} maxLength={500} required/></label></div>
            {action==="reset"&&<div className={s.row}><label>Confirmation : {RESET_SIMULATION_CONFIRM}<input autoComplete="off" value={confirmation} onChange={e=>setConfirmation(e.target.value)} required /></label></div>}
            <div><button type="submit" disabled={busy} className={s.pill}>{action==="reset"?"Initialiser uniquement le bac à sable":"Exécuter la simulation"}</button></div>
          </form>
          <details><summary>Journal de la simulation ({data.events.length} dernières opérations)</summary>
            {!data.events.length&&<p>Aucune opération fictive enregistrée.</p>}
            {data.events.map(e=><p key={e.id}>{new Date(e.at).toLocaleString("fr-FR")} · {sandboxActionLabels[e.action]} · {fmtXof(e.amount)} · {e.reason}</p>)}
          </details>
        </section>
        <section className={s.panel}>
          <h2><ReceiptText size={19} style={{display:"inline"}}/> Remboursements enregistrés</h2>
          {!data.review.refunds.length&&<p>Aucun remboursement enregistré.</p>}
          {data.review.refunds.map(r=><details key={r.id}><summary><span>{r.orderNumber}<small>{r.provider||"Fournisseur non renseigné"} · {new Date(r.at).toLocaleString("fr-FR")}</small></span><span>{formatGatewayAmount(r.amountMinor,r.currency)}<small>{reviewStatus[r.status]||r.status}</small></span></summary><p>Référence : {r.id}</p><p>Motif : {r.reason||"Non renseigné"}</p>{r.status==="pending"&&<p>Réservation maintenue jusqu’à confirmation vérifiée du fournisseur.</p>}</details>)}
        </section>
        <section className={s.panel}>
          <h2><Clock size={19} style={{display:"inline"}}/> Retenues enregistrées</h2>
          {!!data.review.invalidHolds&&<p>{data.review.invalidHolds} retenue(s) à rapprocher : aucune libération automatique.</p>}
          {!data.review.holds.length&&<p>Aucune retenue enregistrée au registre produit.</p>}
          {data.review.holds.map(h=><details key={h.id}><summary><span>{h.store}<small>{h.orderNumber}</small></span><span>{cash(h.netMinorUsd/100)}<small>{reviewStatus[h.state]||h.state}</small></span></summary><p>Échéance : {new Date(h.until).toLocaleString("fr-FR")}</p><p>Référence : {h.id}</p></details>)}
        </section>
        <section className={s.panel}>
          <h2>Commissions de formation en retenue / libérées</h2>
          {!data.review.courseHolds.length&&<p>Aucune commission de formation enregistrée.</p>}
          {data.review.courseHolds.map(h=><details key={h.id}><summary><span>{h.course}<small>{h.orderNumber}</small></span><span>{cash(h.netMinorUsd/100)}<small>{reviewStatus[h.state]||h.state}</small></span></summary>{h.until!==null&&<p>Échéance : {new Date(h.until).toLocaleString("fr-FR")}</p>}<p>Référence : {h.id} · Retraits de formation non ouverts.</p></details>)}
        </section>
        <section className={s.panel}>
          <h2>Demandes de retrait enregistrées</h2>
          {!data.review.payouts.length&&<p>Aucun retrait enregistré.</p>}
          {data.review.payouts.map(p=><details key={p.id}><summary><span>{p.store}<small>{new Date(p.at).toLocaleString("fr-FR")}</small></span><span>{p.amountFcfa.toLocaleString("fr-FR")} FCFA<small>{reviewStatus[p.status]||p.status}</small></span></summary><p>Montant de référence : {p.amountUsd.toLocaleString("fr-FR",{minimumFractionDigits:2,maximumFractionDigits:2})} USD · Montant XOF enregistré au retrait (pas de nouvelle conversion).</p><p>Référence : {p.id}</p></details>)}
        </section>
      </div>}
    </section>
  </div>
}
