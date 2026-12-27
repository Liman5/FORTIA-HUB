"use client";
import {useState} from "react";
import s from "./Studio.module.css";
type Config={settings:{hours:number;gb:number;limits:Record<string,number>;promote:boolean};plans:{code:string;amountMinor:number;isActive:boolean}[];centers:{id:string;centerName:string;storageQuotaGb:number;storageUsedBytes:number}[];subs:string[];sales:{id:string;courseTitle:string;status:string;instructorEarningsUsd:string}[];purchases:{centerId:string;amountGb:number;status:string}[]}
const url="/api/academy/settings";
export default function AcademySettings(){
const [v,set]=useState<Config>(),[note,report]=useState("");
async function load(){try{const r=await fetch(url,{cache:"no-store"});if(!r.ok)throw Error();set(await r.json())}catch{report("Accès réservé à la direction.")}}
async function change(op:object){const reason=prompt("Motif obligatoire pour le journal de gestion");if(!reason)return;
try{const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...op,reason})});const result=await r.json();report(r.ok?"Enregistré.":result.error);if(r.ok)await load()}catch{report("Mise à jour non confirmée.")}}
return <details className={s.studio} onToggle={e=>{if(e.currentTarget.open&&!v)void load()}}><summary>Académie · Stockage, revenus et Android</summary><p role="status">{note}</p>
{v&&<><label>Délai des nouvelles commissions en heures<input type="number" value={v.settings.hours} onChange={e=>set({...v,settings:{...v.settings,hours:+e.target.value}})}/></label>
<label>Quota initial en Go<input type="number" value={v.settings.gb} onChange={e=>set({...v,settings:{...v.settings,gb:+e.target.value}})}/></label>
<div className={s.grid}>{Object.entries(v.settings.limits).map(([k,n])=><label key={k}>{k} · Mo<input type="number" value={n} onChange={e=>set({...v,settings:{...v.settings,limits:{...v.settings.limits,[k]:+e.target.value}}})}/></label>)}</div>
<label className={s.row}><input type="checkbox" checked={v.settings.promote} onChange={e=>set({...v,settings:{...v.settings,promote:e.target.checked}})}/>Application com.fortiahub.app publiée sur Google Play · afficher la promotion</label>
<button onClick={()=>change({action:"settings",...v.settings})}>Appliquer les réglages</button>
<h3>Extensions permanentes</h3>{v.plans.map(p=><div key={p.code}>{p.code} · {p.amountMinor/100} USD <button onClick={()=>change({action:"plan",gb:parseInt(p.code.slice(8)),price:p.amountMinor,enabled:!p.isActive})}>{p.isActive?"Désactiver":"Activer"}</button></div>)}
<button onClick={()=>change({action:"plan",gb:Number(prompt("Capacité en Go, identique pour modifier le prix")),price:Math.round(Number(prompt("Prix USD"))*100),enabled:true})}>Créer ou modifier une offre</button>
{v.centers.map(c=><p key={c.id}>{c.centerName} · {(c.storageUsedBytes/1048576).toFixed(1)} Mo / {c.storageQuotaGb} Go <button onClick={()=>change({action:"quota",id:c.id,gb:Number(prompt("Go supplémentaires"))})}>Ajouter du stockage</button></p>)}
<details><summary>Derniers achats</summary>{v.purchases.map((p,i)=><p key={i}>{v.centers.find(c=>c.id===p.centerId)?.centerName} · {p.amountGb} Go · {p.status}</p>)}</details>
<h3>Sous-catégories</h3>{v.subs.map(sub=><button key={sub} onClick={()=>{const to=prompt("Nouveau nom ou nom existant pour fusionner. Laisser vide pour retirer.",sub);if(to!==null)change({action:"sub",from:sub,to})}}>{sub}</button>)}
<h3>Commissions récentes</h3>{v.sales.map(sale=><p key={sale.id}>{sale.courseTitle} · {sale.instructorEarningsUsd} USD · {sale.status} {sale.status!=="refunded"&&<><button onClick={()=>change({action:"sale",id:sale.id,status:"blocked"})}>Bloquer</button><button onClick={()=>change({action:"sale",id:sale.id,status:"available"})}>Libérer</button></>}</p>)}</>}</details>
}