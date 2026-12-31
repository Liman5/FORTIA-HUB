"use client";
import {useEffect,useRef,useState} from "react";
import {FlaskConical,RefreshCw} from "lucide-react";
import type {SandboxReviewCandidate,SandboxPayout} from "@/lib/data/sandboxWallet";
import {formatGatewayAmount} from "@/lib/data/currency";
import s from "./SandboxWallet.module.css";
type Data={enabled:boolean;candidates:SandboxReviewCandidate[];payouts:(SandboxPayout&{owner:string})[]};
const auth=()=>{const token=localStorage.getItem("fortia_admin_token")||"";return {"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})}};
export default function SandboxWalletAdmin(){
 const [data,setData]=useState<Data|null>(null),[selected,select]=useState<string|null>(null),[reason,setReason]=useState(""),[confirm,setConfirm]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 async function load(){try{const r=await fetch("/api/admin/sandbox-wallet",{headers:auth(),credentials:"include",cache:"no-store"});const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Contrôle indisponible.");setData(j.data);}catch(e){setError(e instanceof Error?e.message:"Connexion impossible.")}}
 useEffect(()=>{void load();window.addEventListener("fortia:sandbox-pilot",load);return()=>window.removeEventListener("fortia:sandbox-pilot",load)},[]);
 function begin(id:string){select(id);setConfirm(false);setReason("");setNotice("");setError("")}
 async function action(input:Record<string,unknown>){
  if(lock.current||!confirm)return;lock.current=true;setBusy(true);setError("");setNotice("");
  try{const r=await fetch("/api/admin/sandbox-wallet",{method:"POST",headers:auth(),credentials:"include",body:JSON.stringify({...input,reason,simulation:true})});const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Action impossible.");setNotice("Action de test enregistrée. Aucun transfert réel effectué.");select(null);setReason("");setConfirm(false);await load()}catch(e){setError(e instanceof Error?e.message:"Connexion impossible.")}finally{lock.current=false;setBusy(false)}
 }
 if(!data?.enabled)return null;
 return <section className={s.scope} aria-label="Contrôle du portefeuille de test"><header className={s.header}><div><span className={s.badge}>SIMULATION SEULEMENT</span><h2><FlaskConical size={18}/> Portefeuille de test</h2><p className={s.caption}>Les rapprochements ci-dessous ne changent jamais la transaction d'origine ni le portefeuille réel.</p></div><button className={s.subtle} type="button" onClick={()=>void load()}><RefreshCw size={16}/> Actualiser</button></header>
  <div className={s.section}><h3>Demandes de retrait simulé</h3>
   {!data.payouts.length&&<p className={s.caption}>Aucune demande.</p>}
   {data.payouts.map(p=><article key={p.id} className={s.form}><div className={s.item}><span><strong>{p.owner}</strong><small className={s.caption}>{p.destination} · simulation<br/>{new Date(p.requestedAt).toLocaleDateString("fr-FR")}</small></span><b>{formatGatewayAmount(p.amountMinor,p.currency)}<small className={s.caption}>{p.status==="pending"?"En attente":p.status==="simulated_paid"?"Versé en simulation":"Refusé"}</small></b></div>
    {p.status==="pending"&&(selected===p.id?<><label className={s.field}>Motif du contrôle<input value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/></label><label className={s.check}><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)} disabled={busy}/>Confirmer le traitement fictif, sans transfert d'argent.</label><button type="button" className={s.btn} disabled={busy||!confirm||reason.trim().length<3} onClick={()=>void action({action:"review",id:p.id,decision:"simulated_paid"})}>Marquer versé en simulation</button><button type="button" className={s.subtle} disabled={busy||!confirm||reason.trim().length<3} onClick={()=>void action({action:"review",id:p.id,decision:"rejected"})}>Refuser le retrait de test</button><button type="button" className={s.subtle} disabled={busy} onClick={()=>select(null)}>Annuler</button></>:<button className={s.subtle} type="button" onClick={()=>begin(p.id)}>Examiner le retrait de test</button>)}
   </article>)}
  </div><div className={s.section}><h3>Anciennes transactions à rapprocher</h3><p className={s.stated}>Attestez une transaction uniquement si vous disposez de la preuve qu'elle était un test. Aucun solde arbitraire ne peut être créé. Un paiement identifié comme réel ou un article non rapproché n'est pas éligible.</p>
   {!data.candidates.length&&<p className={s.caption}>Aucune transaction historique éligible parmi les dernières commandes.</p>}
   {data.candidates.map(c=><article className={s.form} key={c.paymentId}><div className={s.item}><span><strong>{c.orderNumber}</strong><small className={s.caption}>{c.provider} · {new Date(c.confirmedAt).toLocaleDateString("fr-FR")}</small></span><b>{formatGatewayAmount(c.amountMinor,c.currency)}<small className={s.caption}>Net éligible : {formatGatewayAmount(c.netMinor,c.currency)}</small></b></div>
    {c.attested?<p className={s.ok}>Reconnu test · {c.reason}</p>:selected===c.paymentId?<><label className={s.field}>Référence de preuve ou motif (10 caractères minimum)<textarea rows={2} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/></label><label className={s.check}><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)} disabled={busy}/>J'atteste qu'il s'agit d'une transaction de test, vérifiée à partir des données d'origine.</label><button className={s.btn} type="button" disabled={busy||!confirm||reason.trim().length<10} onClick={()=>void action({action:"attest",paymentId:c.paymentId})}>Rapprocher comme test uniquement</button><button className={s.subtle} type="button" disabled={busy} onClick={()=>select(null)}>Annuler</button></>:<button className={s.subtle} type="button" onClick={()=>begin(c.paymentId)}>Attester ce paiement de test</button>}
   </article>)}
  </div>{notice&&<p className={s.ok} role="status">{notice}</p>}{error&&<p role="alert" className={s.error}>{error}</p>}
 </section>
}
