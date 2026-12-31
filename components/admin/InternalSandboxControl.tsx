"use client";

import {useCallback,useEffect,useState} from "react";
import {ShieldCheck,Power,RefreshCw} from "lucide-react";

type State={configured:boolean;allUsers:boolean;enabled:boolean;requested:boolean;updatedAt:string|null};
export function InternalSandboxControl({onChanged}:{onChanged?:()=>void}){
 const [state,setState]=useState<State|null>(null);
 const [restricted,setRestricted]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const request=useCallback(async(enabled?:boolean)=>{
  setBusy(true);setMessage("");
  try{
   const token=localStorage.getItem("fortia_admin_token");
   const r=await fetch("/api/admin/internal-sandbox",{method:enabled===undefined?"GET":"PUT",cache:"no-store",
    headers:{...(token?{Authorization:"Bearer "+token}:{}),...(enabled===undefined?{}:{"Content-Type":"application/json","x-fortia-internal":"sandbox-control"})},
    body:enabled===undefined?undefined:JSON.stringify({enabled})});
   if(r.status===401||r.status===403){setRestricted(true);return}
   const data=await r.json().catch(()=>null);
   if(!r.ok||!data?.success)throw Error(typeof data?.error==="string"?data.error:data?.error?.message||"Impossible de vérifier le mode test.");
   setState(data);
   if(enabled!==undefined){setMessage(data.enabled?"Mode test activé.":"Arrêt des nouvelles opérations de test.");onChanged?.();}
  }catch(e){setMessage((e as Error).message)}
  finally{setBusy(false)}
 },[onChanged]);
 useEffect(()=>{void request()},[request]);
 if(restricted)return null;
 return <section className="rounded-2xl border border-slate-700/60 bg-[#011D46] p-4 sm:p-5 space-y-3" aria-label="Mode test de la plateforme">
  <div className="flex flex-wrap items-center justify-between gap-3">
   <div className="flex items-center gap-3 min-w-0"><span className="inline-flex items-center justify-center h-11 w-11 shrink-0 rounded-xl bg-amber-500/15 text-amber-400"><ShieldCheck size={22}/></span><div><h3 className="text-base font-bold text-white">Mode test de la plateforme</h3><p className="text-xs text-slate-400">Achats, formations accompagnées et retraits simulés</p></div></div>
   <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${state?.enabled?"bg-emerald-500/15 text-emerald-400":"bg-slate-500/15 text-slate-400"}`}>{state?state.enabled?"Activé":"Désactivé":"Vérification…"}</span>
  </div>
  <p className="text-sm text-slate-300 leading-relaxed">{state?.allUsers?"Tous les comptes actifs et inscrits peuvent effectuer les essais. ":"Les essais suivent les restrictions d’accès du serveur. "}Aucun argent réel ne circule. Le mode test est automatiquement interdit si les paiements réels sont activés.</p>
  {state&&!state.configured&&<p className="text-xs text-amber-400">Le serveur ne permet pas actuellement l’activation des opérations de test.</p>}
  <div className="flex flex-wrap gap-2 items-center">
   {state&&<button type="button" disabled={busy||!state.configured&&!state.requested} onClick={()=>void request(!(state.enabled||state.requested))} className={`min-h-11 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50 ${state.enabled||state.requested?"bg-red-600/15 text-red-400 border border-red-500/40":"bg-[#D69E25] text-[#021231]"}`}><Power size={18}/>{state.enabled||state.requested?"Arrêter tous les tests":"Activer les tests"}</button>}
   <button type="button" disabled={busy} onClick={()=>void request()} className="min-h-11 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-600 text-sm font-semibold"><RefreshCw size={17}/>Actualiser</button>
  </div>
  {message&&<p role="status" className="text-xs text-slate-400">{message}</p>}
  <p className="text-xs text-slate-400">Arrêter les tests conserve l’historique et bloque les opérations simulées à venir ; cela n’active jamais les paiements réels.</p>
 </section>;
}
