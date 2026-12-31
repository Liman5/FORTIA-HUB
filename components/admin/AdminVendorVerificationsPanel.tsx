"use client";

import {useEffect,useState} from "react";
import {Eye,RefreshCw,Search,Store,X} from "lucide-react";

type Status="En_attente"|"Approuve"|"Rejete";
type Row={id:string;userId:string|null;applicantName:string;storeName:string;storeCategory:string;storeDescription:string;experienceBio:string;submittedAt:string;status:Status;adminNotes:string;bound:boolean;verification:string|null;stores:{id:string;name:string;status:string}[]};
const labels:Record<Status,string>={En_attente:"Ancienne demande en attente",Approuve:"Historique d’ouverture",Rejete:"Historique refusé"};
const verificationLabel=(r:Row)=>!r.bound?"Dossier historique non rattaché":r.verification==="approuve"?"Identité professionnelle vérifiée":r.verification==="en_attente"?"Vérification en cours":r.verification==="rejete"?"Vérification à compléter":"Identité non vérifiée";
const date=(raw:string)=>new Date(raw).toLocaleString("fr-FR",{dateStyle:"short",timeStyle:"short"});
const statusLabel=(status:string)=>status==="active"?"Active":status==="suspended"?"Suspendue":"Non ouverte";

export function AdminVendorVerificationsPanel(){
 const [query,setQuery]=useState(""),[filter,setFilter]=useState<Status|"all">("all"),[page,setPage]=useState(1),[revision,refresh]=useState(0);
 const [rows,setRows]=useState<Row[]>([]),[counts,setCounts]=useState<Record<string,number>>({}),[total,setTotal]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState(""),[selected,setSelected]=useState<Row|null>(null);
 useEffect(()=>{
  const controller=new AbortController();
  const timer=setTimeout(async()=>{
   setLoading(true);setError("");
   try{
    const token=localStorage.getItem("fortia_admin_token")||"";
    const params=new URLSearchParams({q:query,status:filter,page:String(page)});
    const response=await fetch("/api/admin/professional-history?"+params,{cache:"no-store",signal:controller.signal,headers:token?{Authorization:"Bearer "+token}:{}});
    const result=await response.json();
    if(!response.ok)throw Error(result.error||"Impossible de charger l’historique.");
    if(!controller.signal.aborted){setRows(result.rows);setCounts(result.counts);setTotal(result.total);}
   }catch(e){if(!controller.signal.aborted){setRows([]);setTotal(0);setError(e instanceof Error?e.message:"Historique indisponible.");}}
   finally{if(!controller.signal.aborted)setLoading(false);}
  },200);
  return()=>{clearTimeout(timer);controller.abort()};
 },[query,filter,page,revision]);
 return <section className="space-y-4 min-w-0">
  <div className="rounded-2xl border border-slate-700 bg-[#011D46] p-4 space-y-2">
   <h2 className="font-black text-white text-base">Historique des ouvertures de boutiques</h2>
   <p className="text-sm text-slate-300">Aucune deuxième approbation. Le compte est vérifié une seule fois dans « Vérification professionnelle », puis le titulaire ouvre ses activités. Les anciennes décisions sont conservées en lecture seule.</p>
  </div>
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2" aria-label="Filtres d’historique">
   {(["all","En_attente","Approuve","Rejete"] as const).map(s=><button type="button" key={s} aria-pressed={s===filter} onClick={()=>{setFilter(s);setPage(1)}} className={"rounded-xl border p-3 text-left text-sm "+(s===filter?"border-[#D69E25] bg-[#011D46] text-white":"border-slate-700 bg-[#021231] text-slate-300")}><strong className="block text-xl">{s==="all"?Object.values(counts).reduce((a,b)=>a+b,0):counts[s]||0}</strong>{s==="all"?"Tous les dossiers":labels[s]}</button>)}
  </div>
  <div className="flex flex-wrap items-center gap-2">
   <label className="flex flex-1 min-w-0 items-center gap-2 bg-[#011D46] border border-slate-700 rounded-xl px-3 py-2"><Search size={17}/><input aria-label="Rechercher dans l’historique" placeholder="Nom, boutique, catégorie…" value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}} className="bg-transparent min-w-0 w-full text-sm"/></label>
   <button type="button" onClick={()=>refresh(v=>v+1)} disabled={loading} className="border border-slate-700 rounded-xl px-3 py-2 flex items-center gap-2 text-xs"><RefreshCw size={16}/>Actualiser</button>
  </div>
  {error&&<p role="alert" className="text-rose-300">{error}</p>}
  {loading?<p role="status">Chargement de l’historique…</p>:!rows.length?<p>Aucun historique pour ce filtre.</p>:<div className="space-y-2">{rows.map(r=><article key={r.id} className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-slate-700 bg-[#011D46] p-4">
   <Store className="shrink-0 text-[#D69E25]" aria-hidden="true"/>
   <div className="flex-1 min-w-0"><h3 className="text-sm font-bold break-words">{r.storeName}</h3><p className="text-xs break-words text-slate-300">{r.applicantName} · {r.storeCategory}</p><p className="text-xs">{date(r.submittedAt)}</p><p className={"text-xs "+(r.verification==="approuve"?"text-emerald-300":"text-amber-300")}>{verificationLabel(r)}</p></div>
   <span className="text-xs rounded-full border border-slate-600 px-2 py-1">{labels[r.status]}</span>
   <button type="button" onClick={()=>setSelected(r)} className="flex items-center gap-2 border border-slate-600 px-3 py-2 rounded-xl text-xs"><Eye size={15}/>Consulter</button>
  </article>)}</div>}
  {!loading&&total>0&&<nav aria-label="Pagination historique" className="flex flex-wrap items-center gap-3"><button type="button" disabled={page<=1} onClick={()=>setPage(p=>p-1)} className="border rounded-lg px-3 py-2 disabled:opacity-40">Précédent</button><span className="text-sm">Page {page} sur {Math.max(1,Math.ceil(total/30))}</span><button type="button" disabled={page*30>=total} onClick={()=>setPage(p=>p+1)} className="border rounded-lg px-3 py-2 disabled:opacity-40">Suivant</button></nav>}
  {selected&&<div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-3" onClick={e=>{if(e.target===e.currentTarget)setSelected(null)}}><section role="dialog" aria-modal="true" aria-label="Historique de boutique" className="w-full max-w-xl max-h-[88dvh] overflow-y-auto rounded-2xl bg-[#021231] text-white border border-slate-700 p-5 space-y-4">
   <header className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-sm text-[#D69E25]">Historique · lecture seule</p><h3 className="text-xl font-bold break-words">{selected.storeName}</h3></div><button type="button" aria-label="Fermer" onClick={()=>setSelected(null)} className="px-2 py-2 border rounded-xl"><X size={19}/></button></header>
   <dl className="space-y-3 text-sm break-words"><div><dt className="text-slate-400">Titulaire historique</dt><dd>{selected.applicantName}</dd></div><div><dt className="text-slate-400">Statut du dossier</dt><dd>{labels[selected.status]}</dd></div><div><dt className="text-slate-400">Identité professionnelle</dt><dd>{verificationLabel(selected)}</dd></div><div><dt className="text-slate-400">Description</dt><dd>{selected.storeDescription||"Non renseignée"}</dd></div><div><dt className="text-slate-400">Expérience / motivation</dt><dd>{selected.experienceBio||"Non renseignée"}</dd></div>{selected.adminNotes&&<div><dt className="text-slate-400">Note historique</dt><dd>{selected.adminNotes}</dd></div>}<div><dt className="text-slate-400">Boutiques liées au compte (UUID)</dt><dd>{selected.stores.length?selected.stores.map(s=><p key={s.id}>{s.name} · {statusLabel(s.status)}</p>):"Aucune boutique liée"}</dd></div></dl>
   <p className="text-sm rounded-xl border border-slate-600 bg-[#011D46] p-3">{!selected.bound?"Cet ancien dossier n’est pas rattaché à un compte. Aucun rapprochement par e-mail ou nom n’est effectué.":selected.verification==="approuve"?"Le titulaire peut reprendre son ouverture depuis son espace professionnel, sans seconde validation. Les suspensions restent distinctes.":"La décision d’identité se fait uniquement dans Vérification professionnelle."}</p>
  </section></div>}
 </section>
}
export default AdminVendorVerificationsPanel;
