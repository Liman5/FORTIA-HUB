"use client";

import {useRef,useState} from "react";
import {ChevronDown,Globe,RefreshCw} from "lucide-react";
import {getPlatformUserCountries} from "@/lib/services/admin/platformUsers";
import type {PlatformUserCountryStats} from "@/lib/data/platformUserCountryStats";
import styles from "./AdminCountryStats.module.css";

const format=(n:number)=>new Intl.NumberFormat("fr-FR").format(n);

export function AdminCountryStats(){
  const [open,setOpen]=useState(false);
  const [data,setData]=useState<PlatformUserCountryStats|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const inFlight=useRef(false);

  async function load(){
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setError("");
    try{
      const result=await getPlatformUserCountries();
      if(result.success&&result.data)setData(result.data);
      else {setData(null);setError(result.error||"Statistiques indisponibles.");}
    } catch {
      setData(null);setError("Statistiques indisponibles.");
    } finally{
      inFlight.current=false;setBusy(false);
    }
  }
  function toggle(){
    const next=!open;
    setOpen(next);
    if(next&&!data)void load();
  }
  return <section className={styles.panel} aria-label="Répartition des comptes par pays">
    <button type="button" className={styles.trigger} onClick={toggle} aria-expanded={open}>
      <span className={styles.icon}><Globe size={20} aria-hidden="true"/></span>
      <span className={styles.heading}><strong>Inscriptions par pays</strong><small>Pays du numéro de téléphone et sources de découverte</small></span>
      <ChevronDown aria-hidden="true" size={19} className={open?styles.rotated:""}/>
    </button>
    {open&&<div className={styles.body}>
      <p className={styles.description}>Comptes inscrits, hors comptes de démonstration et anonymisés. Le pays est déduit du numéro international actuellement renseigné, et non du lieu de résidence.</p>
      <div className={styles.toolbar}>
        <span>Répartition globale</span>
        <button type="button" onClick={()=>void load()} disabled={busy} aria-label="Actualiser la répartition par pays"><RefreshCw size={15} aria-hidden="true" className={busy?styles.spin:""}/><span>Actualiser</span></button>
      </div>
      {busy&&<p role="status" className={styles.description}>Calcul des statistiques…</p>}
      {error&&<p role="alert" className={styles.error}>{error}</p>}
      {data&&<>
        <div className={styles.metrics}>
          <div><strong>{format(data.total)}</strong><small>Comptes comptés</small></div>
          <div><strong>{format(data.identified)}</strong><small>Comptes avec pays identifié</small></div>
          <div><strong>{format(data.unknown)}</strong><small>Non identifiés</small></div>
        </div>
        <ul className={styles.countries} aria-label="Comptes par pays">
          {data.countries.map(row=><li key={row.country}>
            <span>{row.name} <small>({row.country})</small></span><strong>{format(row.count)}</strong>
            <span className={styles.track} aria-hidden="true"><span style={{width:(data.total?row.count/data.total*100:0)+"%"}}/></span>
          </li>)}
          <li className={styles.unknown}><span>Pays non déterminé <small>(numéro absent, invalide ou ambigu)</small></span><strong>{format(data.unknown)}</strong></li>
        </ul>
        {data.total===0&&<p className={styles.description}>Aucun compte à comptabiliser pour le moment.</p>}
        <div className={styles.discovery}>
          <h4>Comment les membres ont découvert Fortia Hub</h4>
          <p className={styles.description}>Question facultative proposée après l’inscription personnelle.</p>
          <p className={styles.sourceSummary}>{format(data.discovery.answered)} réponses · {format(data.discovery.unanswered)} sans réponse</p>
          <ul className={styles.countries} aria-label="Sources de découverte">
            {data.discovery.sources.map(row=><li key={row.source}><span>{row.name}</span><strong>{format(row.count)}</strong><span className={styles.track} aria-hidden="true"><span style={{width:(data.discovery.answered?row.count/data.discovery.answered*100:0)+"%"}}/></span></li>)}
            {data.discovery.answered===0&&<li className={styles.unknown}><span>Aucune réponse enregistrée.</span></li>}
          </ul>
        </div>
      </>}
    </div>}
  </section>
}
