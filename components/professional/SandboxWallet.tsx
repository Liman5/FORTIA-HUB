"use client";
import {useEffect,useRef,useState} from "react";
import {FlaskConical,ArrowUpRight,RefreshCw} from "lucide-react";
import type {SandboxWalletData,SandboxWalletCurrency} from "@/lib/data/sandboxWallet";
import {simulationDestinations} from "@/lib/data/sandboxWallet";
import {formatGatewayAmount} from "@/lib/data/currency";
import s from "./SandboxWallet.module.css";
const label={provider:"Paiement de test vérifié","provider-sandbox":"Paiement de test vérifié","admin-attested":"Historique attesté test",protection:"Tranche Protection libérée"};
const status={pending:"En attente (test)",simulated_paid:"Versé en simulation",rejected:"Refusé"};
function minorValue(v:string,currency:SandboxWalletCurrency){
 v=v.replace(/[\s\u00a0\u202f]/g,"").replace(",",".");
 if(currency==="USD"?!/^\d+(\.\d{1,2})?$/.test(v):!/^\d+$/.test(v))return 0;
 const amount=Number(v)*(currency==="USD"?100:1),integer=Math.round(amount);
 return Number.isSafeInteger(integer)&&Math.abs(amount-integer)<1e-6?integer:0;
}
export default function SandboxWallet(){
 const [data,setData]=useState<SandboxWalletData|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const [currency,setCurrency]=useState<SandboxWalletCurrency>("USD"),[amount,setAmount]=useState("");
 const [destination,setDestination]=useState<string>(simulationDestinations[0]),[confirmed,setConfirmed]=useState(false);
 const [opened,open]=useState(false),inFlight=useRef(false),retry=useRef<{key:string;id:string}|null>(null);
 async function load(){
  try{const r=await fetch("/api/professional/sandbox-wallet",{cache:"no-store",credentials:"include"});
   const j=await r.json();if(r.status===401||r.status===403){setData(null);return;}if(!r.ok||!j.success)throw Error(j.error||"Le portefeuille de test est indisponible.");
   setData(j.data);setError("");
  }catch(e){setError(e instanceof Error?e.message:"Connexion impossible.");}
 }
 useEffect(()=>{void load();window.addEventListener("fortia:wallet",load);return()=>window.removeEventListener("fortia:wallet",load)},[]);
 const balance=data?.balances.find(b=>b.currency===currency);
 const minor=minorValue(amount,currency),valid=!!balance&&!balance.overdrawn&&minor>0&&minor<=balance.available&&confirmed;
 function start(next:SandboxWalletCurrency){setCurrency(next);setAmount("");setConfirmed(false);open(true);setNotice("");setError("");}
 async function submit(e:React.FormEvent){
  e.preventDefault();if(!valid||inFlight.current)return;
  inFlight.current=true;setBusy(true);setNotice("");setError("");
  const key=[currency,minor,destination].join(":");if(retry.current?.key!==key)retry.current={key,id:crypto.randomUUID()};
  try{
   const r=await fetch("/api/professional/sandbox-wallet",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({requestId:retry.current.id,currency,amountMinor:minor,destination,simulation:true})});
   const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Demande non enregistrée.");
   retry.current=null;setNotice("Demande de retrait de test enregistrée. Aucun versement réel ni code SMS ne sera envoyé.");open(false);await load();
  }catch(e){setError(e instanceof Error?e.message:"Connexion impossible.");}finally{setBusy(false);inFlight.current=false}
 }
 if(!data?.enabled)return null;
 return <section className={s.scope} aria-label="Portefeuille de test">
   <header className={s.header}><div><span className={s.badge}>SIMULATION</span><h2><FlaskConical size={19}/> Portefeuille de test</h2><p className={s.caption}>Gains calculés uniquement à partir des achats de test rapprochés, et des tranches Protection effectivement libérées.</p></div><button type="button" className={s.subtle} aria-label="Actualiser le portefeuille de test" onClick={()=>void load()}><RefreshCw size={16}/></button></header>
   <div className={s.grid}>{data.balances.map(b=><article className={s.balance} key={b.currency}><small>Disponible en simulation · {b.currency==="XOF"?"FCFA":"USD"}</small><strong>{formatGatewayAmount(b.available,b.currency)}</strong><p>En attente : {formatGatewayAmount(b.pending,b.currency)}</p><p>Versé en simulation : {formatGatewayAmount(b.paid,b.currency)}</p><button type="button" className={s.btn} disabled={b.available<1||b.overdrawn||busy} onClick={()=>start(b.currency)}><ArrowUpRight size={16}/> Retrait test</button>{b.overdrawn&&<p role="alert">Solde à rapprocher après remboursement ou gel.</p>}</article>)}</div>
   {!data.balances.some(b=>b.earned>0)&&<p className={s.stated}>Aucun gain de test rapproché. Effectuez un achat de test ou demandez à la direction de rapprocher les anciennes transactions. Les historiques non prouvés restent exclus.</p>}
   {opened&&<form className={s.form} onSubmit={submit}><h3>Demander un retrait simulé</h3><p className={s.caption}>Destinataire virtuel de simulation. Aucun vrai numéro Mobile Money ni code confidentiel n'est demandé.</p>
      <label className={s.field}>Opérateur de simulation<select value={destination} onChange={e=>{setDestination(e.target.value);setConfirmed(false)}} disabled={busy}>{simulationDestinations.map(x=><option key={x}>{x}</option>)}</select></label>
      <label className={s.field}>Montant de test ({currency==="XOF"?"FCFA":"USD"})<input value={amount} inputMode={currency==="USD"?"decimal":"numeric"} onChange={e=>{setAmount(e.target.value);setConfirmed(false)}} disabled={busy} required placeholder={currency==="XOF"?"5 000":"20.00"}/></label>
      <p className={s.caption}>Maximum : {formatGatewayAmount(balance?.available||0,currency)}. Aucun frais réel ni conversion entre les devises.</p>
      <label className={s.check}><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy}/>Je confirme une demande de simulation uniquement.</label>
      <button className={s.btn} type="submit" disabled={!valid||busy}>{busy?"Enregistrement…":"Confirmer le retrait de test"}</button>
      <button className={s.subtle} type="button" disabled={busy} onClick={()=>open(false)}>Annuler</button>
   </form>}
   {notice&&<p role="status" className={s.ok}>{notice}</p>}{error&&<p role="alert" className={s.error}>{error}</p>}
   {data.payouts.length>0&&<div className={s.section}><h3>Retraits de test</h3><div className={s.list}>{data.payouts.map(p=><article className={s.item} key={p.id}><span><strong>{p.destination} · simulation</strong><small className={s.caption}>{new Date(p.requestedAt).toLocaleDateString("fr-FR")} · {status[p.status]}</small></span><b>{formatGatewayAmount(p.amountMinor,p.currency)}</b></article>)}</div></div>}
   {data.credits.length>0&&<details className={s.section}><summary>Justificatifs des gains de test</summary><div className={s.list}>{data.credits.map(c=><article className={s.item} key={c.id}><span><strong>{c.title}</strong><small className={s.caption}>{c.ref} · {label[c.source]}<br/>Brut : {formatGatewayAmount(c.gross,c.currency)} · Commission : {formatGatewayAmount(c.fee,c.currency)}</small></span><b>{formatGatewayAmount(c.net,c.currency)}</b></article>)}</div></details>}
   <p className={s.stated}>Ce portefeuille est distinct du solde réel. Les demandes seront examinées par la direction, sans aucun versement ni appel à un prestataire de paiement.</p>
 </section>
}
