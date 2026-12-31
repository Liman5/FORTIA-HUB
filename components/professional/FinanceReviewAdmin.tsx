"use client";
import { useEffect, useState } from 'react';
import { ShieldCheck, ReceiptText, Clock, AlertTriangle } from 'lucide-react';
import { formatGatewayAmount, formatDisplayUsd } from '@/lib/data/currency';
import { useDisplayCurrency } from '@/lib/store/useDisplayCurrency';
import type { FinanceReviewResponse } from '@/lib/data/financeReview';
import s from './Professional.module.css';
import SandboxWalletAdmin from './SandboxWalletAdmin';
const reviewStatus:Record<string,string>={
  pending:"En attente de confirmation", blocked:"Bloqué", available:"Libéré", refunded:"Remboursé", succeeded:"Confirmé",
  failed:"Échoué", reconciliation:"À rapprocher", En_attente:"En attente de validation", Paye:"Payé", Rejete:"Refusé"
};
function headers() {
  const token=typeof window==="undefined"?"":localStorage.getItem("fortia_admin_token")||"";
  return {"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})};
}
export function FinanceReviewAdmin(){
  const {currency:displayCurrency}=useDisplayCurrency();
  const [data,setData]=useState<FinanceReviewResponse|null>(null);
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  async function load(){setBusy(true);setNotice('');try{
    const r=await fetch('/api/professional/finance-review',{headers:headers(),cache:'no-store',credentials:'include'});
    const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||'Données indisponibles.');setData(j.data);
  }catch(e){setNotice(e instanceof Error?e.message:'Données indisponibles.')}finally{setBusy(false)}}
  useEffect(()=>{void load()},[]);
  const cash=(usd:number)=>formatDisplayUsd(usd,{rate:data?.rate||600,showSecondaryUsd:false,displayCurrency});
  return <div className={s.scope} style={{paddingBottom:12}}>
    <SandboxWalletAdmin/>
    <section className={s.panel} style={{marginTop:12,marginBottom:12}}>
      <h2><ShieldCheck size={20} style={{display:"inline"}}/> Contrôle financier</h2>
      <p>Direction uniquement. Consultation des transactions et remboursements enregistrés par les parcours habituels, sans modification des portefeuilles.</p>
      <button type="button" className={s.pill} disabled={busy} onClick={()=>void load()}>Actualiser le contrôle</button>
      <p role="status">{busy?"Chargement…":notice}</p>
      {data&&<div className={s.stack}>
        <section className={s.panel}>
          <h2><AlertTriangle size={18} style={{display:"inline"}}/> Provenance des soldes existants</h2>
          <p>Paiements sandbox confirmés : {data.preview.paymentCounts.sandboxConfirmed} · Autres essais sandbox : {data.preview.paymentCounts.sandboxOther} · Paiements non classifiés : {data.preview.paymentCounts.unclassified}. Paiements live confirmés : {data.preview.paymentCounts.liveConfirmed} · Autres live : {data.preview.paymentCounts.liveOther}.</p>
          <p>{data.preview.demoStores} boutiques marquées démonstration : {cash(data.preview.demoRecordedMinorUsd/100)} enregistré(s).</p>
          <p>{data.preview.unclassifiedStores} autres boutiques : {cash(data.preview.unclassifiedRecordedMinorUsd/100)} enregistré(s).</p>
          <p><strong>Historique conservé.</strong> Un fournisseur connecté ou une boutique de démonstration ne prouve pas qu’un solde enregistré est uniquement fictif. Les essais se font via le fournisseur sandbox, sans crédit manuel de soldes.</p>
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
