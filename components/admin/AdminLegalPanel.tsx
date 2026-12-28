"use client";
import {useEffect,useState} from "react";
import {LEGAL_MAX_LENGTH,LEGAL_TERMS_URL,LEGAL_PRIVACY_URL,type LegalBundle,type LegalDraft} from "@/lib/data/legal";

type Data={published:LegalBundle; draft:LegalDraft; history:Pick<LegalBundle,"version"|"publishedAt"|"internalTest">[]};
async function legalRequest(payload?:object):Promise<Data>{
  const token=localStorage.getItem("fortia_admin_token");
  const res=await fetch("/api/admin/legal",{method:payload?"PUT":"GET",cache:"no-store",headers:{
    ...(token?{Authorization:`Bearer ${token}`}:{}),...(payload?{"Content-Type":"application/json","x-fortia":"legal"}:{})},...(payload?{body:JSON.stringify(payload)}:{})});
  const body=await res.json();
  if(!res.ok)throw new Error(typeof body.error==="string"?body.error:body.error?.message||"Opération impossible.");
  return body;
}
export default function AdminLegalPanel(){
  const [data,setData]=useState<Data|null>(null);
  const [terms,setTerms]=useState("");
  const [privacy,setPrivacy]=useState("");
  const [working,setWorking]=useState(true);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const [confirm,setConfirm]=useState(false);
  const [internalTest,setInternalTest]=useState(true);
  const apply=(value:Data)=>{setData(value);setTerms(value.draft.terms);setPrivacy(value.draft.privacy);setInternalTest(value.published.internalTest);};
  async function run(payload?:object){
    setWorking(true);setError("");setMessage("");
    try{apply(await legalRequest(payload));setConfirm(false);if(payload)setMessage("Opération enregistrée.");}
    catch(e){setError(e instanceof Error?e.message:"Opération impossible.");}
    finally{setWorking(false);}
  }
  useEffect(()=>{let alive=true;legalRequest().then(v=>{if(alive)apply(v);}).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setWorking(false);});return()=>{alive=false;};},[]);
  const dirty=!!data&&(terms!==data.draft.terms||privacy!==data.draft.privacy);
  const valid=!!terms.trim()&&!!privacy.trim();
  const field="w-full min-h-72 rounded-xl border border-slate-500 bg-[#0b2343] text-white p-4 leading-relaxed resize-y focus:outline-2 focus:outline-amber-400";
  const button="rounded-xl px-4 py-3 font-bold border border-slate-500 disabled:opacity-50 disabled:cursor-not-allowed";
  return <section className="space-y-5">
    {error&&<p role="alert" className="rounded-xl border border-red-500 bg-red-900/30 p-3 text-red-100">{error}</p>}
    {message&&<p role="status" className="rounded-xl border border-emerald-500 bg-emerald-900/30 p-3 text-emerald-100">{message}</p>}
    {!data?<><p>{working?"Chargement…":"Documents indisponibles."}</p>{!working&&<button className={button} onClick={()=>void run()}>Réessayer</button>}</>:<>
      <div className="rounded-2xl border border-slate-600 p-4 space-y-2">
        <h3 className="font-black text-lg">Version consultable par les utilisateurs</h3>
        <p className="text-sm break-all">{data.published.version} · {data.published.internalTest?"Test interne":"Version publiée"}</p>
        <div className="flex flex-wrap gap-4"><a href={LEGAL_TERMS_URL} target="_blank" rel="noopener noreferrer" className="underline text-amber-300">Consulter les CGU</a><a href={LEGAL_PRIVACY_URL} target="_blank" rel="noopener noreferrer" className="underline text-amber-300">Consulter la confidentialité</a></div>
      </div>
      <div className="rounded-2xl border border-slate-600 p-4 space-y-4">
        <h3 className="font-black text-lg">Brouillon privé</h3><p className="text-sm text-slate-300">L’enregistrement ne modifie pas les textes consultables. Publiez uniquement après validation des deux documents.</p>
        <label className="block font-bold">Conditions générales d’utilisation<textarea className={field} value={terms} onChange={e=>setTerms(e.target.value)} maxLength={LEGAL_MAX_LENGTH} disabled={working||confirm}/></label>
        <label className="block font-bold">Politique de confidentialité<textarea className={field} value={privacy} onChange={e=>setPrivacy(e.target.value)} maxLength={LEGAL_MAX_LENGTH} disabled={working||confirm}/></label>
        <div className="flex flex-wrap gap-3">
          <button className={button+" bg-amber-400 text-slate-950"} disabled={working||!valid||confirm} onClick={()=>void run({action:"save",revision:data.draft.revision,terms,privacy})}>Enregistrer le brouillon</button>
          <button className={button} disabled={working||dirty||!data.draft.revision||confirm} onClick={()=>setConfirm(true)}>Publier une nouvelle version</button>
          <button className={button} disabled={working||confirm} onClick={()=>{if(!dirty||window.confirm("Abandonner les modifications non enregistrées ?"))void run();}}>Actualiser</button>
        </div>
        {confirm&&<div role="group" aria-label="Confirmer la publication" className="rounded-xl border border-amber-400 p-4 space-y-3 bg-[#142f4d]">
          <h4 className="font-bold">Confirmer la publication</h4>
          <p className="text-sm">Les deux textes enregistrés deviendront immédiatement consultables. Une nouvelle version sera exigée à l’inscription. Les versions précédentes restent archivées.</p>
          <label className="flex gap-3 items-start"><input type="checkbox" className="mt-1" checked={internalTest} onChange={e=>setInternalTest(e.target.checked)} disabled={working}/>Publier comme version de test interne (recommandé avant validation juridique)</label>
          {!internalTest&&<p className="text-amber-300 text-sm">En décochant, vous confirmez avoir validé les documents pour l’ouverture publique.</p>}
          <div className="flex flex-wrap gap-3"><button className={button} disabled={working} onClick={()=>setConfirm(false)}>Annuler</button><button className={button+" bg-amber-400 text-slate-950"} disabled={working} onClick={()=>void run({action:"publish",revision:data.draft.revision,internalTest,confirmed:true})}>Confirmer et publier</button></div>
        </div>}
      </div>
      <div className="rounded-2xl border border-slate-600 p-4 space-y-2"><h3 className="font-black text-lg">Historique des versions publiées</h3>
      <ul className="grid gap-2">{data.history.map(v=><li className="rounded-lg border border-slate-600 p-3 text-sm break-all" key={v.version}>{v.version} · {v.publishedAt?new Date(v.publishedAt).toLocaleString("fr-FR"):"Version initiale"} · {v.internalTest?"Test interne":"Publiée"}{v.version===data.published.version?" · Actuelle":""}</li>)}</ul></div>
    </>}
  </section>;
}
