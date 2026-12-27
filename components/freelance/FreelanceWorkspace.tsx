"use client";

import { useEffect, useState, type FormEvent } from "react";
import {Atelier} from "../Atelier";
import Link from "next/link";
import { ArrowRight, BriefcaseBusiness, CheckCircle2, Eye, FolderOpen, Plus, Save, Star, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { apiWritePlatform } from "@/lib/services/platformWrite";
import type { FreelanceServiceDraft, FreelanceWorkspaceData } from "@/lib/data/freelanceWorkspace";
import styles from "./FreelanceWorkspace.module.css";

const categories = ["IA & Automatisation", "Développement Web", "Développement Mobile", "UI/UX & Infographie", "Montage vidéo", "Branding"];
const categoryList = (current: string) => [...new Set([...(current ? [current] : []), ...categories])];

export function FreelanceWorkspace({ initial }: { initial: FreelanceWorkspaceData }) {
  const [title, setTitle] = useState(initial.title);
  const [bio, setBio] = useState(initial.bio);
  const [category, setCategory] = useState(initial.category);
  const [location, setLocation] = useState(initial.location);
  const [hourlyRate, setHourlyRate] = useState(initial.hourlyRate);
  const [skills, setSkills] = useState(initial.skills.join(", "));
  const [services, setServices] = useState(initial.services);
  const [servicesChanged, setServicesChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; message: string } | null>(null);

  useEffect(() => {
    try {
      const message = sessionStorage.getItem("freelance.saved");
      sessionStorage.removeItem("freelance.saved");
      if (message) setNotice({ error: false, message });
    } catch { /* stockage désactivé */ }
  }, []);
  const changeService = (key: string, changes: Partial<FreelanceServiceDraft>) => {
    setServices(rows => rows.map(row => row.key === key ? { ...row, ...changes } : row));
    setServicesChanged(true);
  };

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setNotice(null);
    const nextSkills = [...new Set(skills.split(",").map(value => value.trim()).filter(Boolean))];
    if (!title.trim() || (!initial.id && !bio.trim())) {
      setNotice({ error: true, message: "Renseignez votre titre professionnel et une présentation avant de publier." });
      return;
    }
    if (nextSkills.length > 30 || nextSkills.some(skill => skill.length > 60)) {
      setNotice({ error: true, message: "Ajoutez jusqu’à 30 compétences de 60 caractères maximum." });
      return;
    }
    if (servicesChanged && services.some(service => !service.title.trim())) {
      setNotice({ error: true, message: "Donnez un titre à chaque prestation, ou retirez du formulaire les lignes incomplètes." });
      return;
    }

    setSaving(true);
    const result = await apiWritePlatform("update-freelance-profile", {
      title, bio, category, location, hourlyRate, skills: nextSkills,
      ...(servicesChanged ? { services: services.map(({ key, isActive, ...service }) => service) } : {}),
    });
    if (result.success) {
      setNotice({ error: false, message: initial.id ? "Vos modifications ont été enregistrées." : "Votre fiche freelance a été publiée." });
      // IDs générés côté serveur : les récupérer avant de pouvoir modifier les prestations à nouveau.
      try { sessionStorage.setItem("freelance.saved", initial.id ? "Vos modifications ont été enregistrées." : "Votre fiche freelance a été publiée."); }
      catch { /* Le rechargement récupère quand même les prestations enregistrées. */ }
      window.location.reload();
    } else {
      setNotice({ error: true, message: result.error || "L’enregistrement a échoué. Réessayez dans un instant." });
      setSaving(false);
    }
  }

  return <>
    <header className="fh-scene"><h1>Espace freelance</h1><p>Vos services et réalisations</p><div aria-hidden="true" className="fh-freelance"/></header>
    <section className={styles.summary} aria-label="Résumé de la fiche">
      <div className={styles.identity}>
        {initial.avatar ? <img src={initial.avatar} alt="" /> : <span className={styles.avatar}><UserRound aria-hidden="true" /></span>}
        <div><strong>{initial.name}</strong><small>{initial.title || "Titre à compléter"}</small></div>
      </div>
      <div className={styles.metric}><BriefcaseBusiness aria-hidden="true" /><div><strong>{initial.services.length}</strong><small>{initial.services.length===1?"Service":"Services"}</small></div></div>
      {initial.completedJobs !== null && <div className={styles.metric}><CheckCircle2 aria-hidden="true" /><div><strong>{initial.completedJobs}</strong><small>Missions</small></div></div>}
      {!!initial.rating&&<div className={styles.metric}><Star aria-hidden="true"/><div><strong>{initial.rating.toLocaleString("fr-FR")}/5</strong><small>Note</small></div></div>}
      {initial.publicProfile && initial.id ?
        <Link href={"/freelances/" + encodeURIComponent(initial.id)} className={styles.secondary}><Eye aria-hidden="true" /> Voir ma fiche publique</Link> :
        <span className={styles.status}><ShieldCheck aria-hidden="true" />{initial.id ? "Fiche non visible publiquement" : "Fiche pas encore créée"}</span>}
    </section>
    {initial.services.length>0&&<section className={styles.serviceList}><h2>Mes services</h2>
      {initial.services.slice(0,3).map((item,index)=><a href={"#service-"+index} key={item.key}><Atelier motif={index%2===0?"freelance":"portfolio"} width={70}/><div><strong>{item.title}</strong><small>{item.isActive===false?"Inactif":item.isActive?"Actif":"Enregistré"} · Dès {item.startingPrice.toLocaleString("fr-FR")} USD</small></div><ArrowRight size={16}/></a>)}
    </section>}
    <nav className={styles.jump} aria-label="Sections de l’espace freelance">
      <a href="#profil">Profil</a><a href="#prestations">Prestations</a><a href="#realisations">Portfolio</a><Link href="/messages">Messages</Link>
    </nav>
    <form className={styles.form} onSubmit={save}>
      <fieldset disabled={saving} className={styles.fields}>
        <section id="profil" className={styles.panel} aria-labelledby="freelance-title">
          <div className={styles.panelHead}><span className={styles.marker}><UserRound aria-hidden="true" /></span>
            <div><h2 id="freelance-title">Profil professionnel</h2><p>Renseignez les informations qui présentent votre activité.</p></div></div>
          <div className={styles.grid}>
            <label>Titre professionnel<input value={title} onChange={event => setTitle(event.target.value)} maxLength={160} required /></label>
            <label>Catégorie<select value={category} onChange={event => setCategory(event.target.value)}><option value="">Choisir une catégorie</option>
              {categoryList(initial.category).map(item => <option key={item}>{item}</option>)}</select></label>
            <label>Localisation<input value={location} onChange={event => setLocation(event.target.value)} maxLength={120} placeholder="Ville, pays" /></label>
            <label>Tarif horaire (USD)<input type="number" min="0" max="99999999.99" step=".01" value={hourlyRate} onChange={event => setHourlyRate(Number(event.target.value))} /></label>
            <label className={styles.full}>Présentation<textarea value={bio} onChange={event => setBio(event.target.value)} maxLength={3000} rows={4} required={!initial.id} /></label>
            <label className={styles.full}>Compétences<input value={skills} onChange={event => setSkills(event.target.value)} maxLength={1860} placeholder="Ex. React, Figma, rédaction" />
              <small>Séparez les compétences par des virgules.</small></label>
          </div>
        </section>
        <section id="prestations" className={styles.panel} aria-labelledby="freelance-services">
          <div className={styles.panelHead}><span className={styles.marker}><BriefcaseBusiness aria-hidden="true" /></span>
            <div><h2 id="freelance-services">Prestations</h2><p>Décrivez les services proposés, leur tarif de départ et leur délai.</p></div>
          </div>
          {!services.length && <p className={styles.empty}>Aucune prestation pour le moment.</p>}
          {services.map((service, index) => <div id={"service-"+index} className={styles.service} key={service.key}>
            <div className={styles.serviceHead}><h3><small>{String(index+1).padStart(2,"0")} · </small>{service.title || "Prestation " + (index + 1)}</h3>
              {service.isActive === false && <span className={styles.status}>Non active</span>}
              <button type="button" className={styles.delete} aria-label={"Retirer la prestation " + (service.title || (index + 1))} onClick={() => {
                setServices(rows => rows.filter(row => row.key !== service.key)); setServicesChanged(true);
              }}><Trash2 aria-hidden="true" /></button>
            </div>
            <div className={styles.grid}>
              <label>Titre<input value={service.title} maxLength={160} onChange={event => changeService(service.key, { title: event.target.value })} required /></label>
              <label>Catégorie<select value={service.category} onChange={event => changeService(service.key, { category: event.target.value })}><option value="">Sans catégorie</option>
                {categoryList(service.category).map(item => <option key={item}>{item}</option>)}</select></label>
              <label>Tarif de départ (USD)<input type="number" min="0" max="99999999.99" step=".01" value={service.startingPrice} onChange={event => changeService(service.key, { startingPrice: Number(event.target.value) })} /></label>
              <label>Délai (jours)<input type="number" min="1" max="3650" step="1" value={service.deliveryDays} onChange={event => changeService(service.key, { deliveryDays: Number(event.target.value) })} required /></label>
              <label className={styles.full}>Description<textarea rows={2} value={service.description} maxLength={2000} onChange={event => changeService(service.key, { description: event.target.value })} /></label>
            </div>
          </div>)}
          <button type="button" className={styles.secondary} disabled={services.length >= 50} onClick={() => {
            const key = crypto.randomUUID();
            setServices(rows => [...rows, { key, title: "", category: "", description: "", startingPrice: 0, deliveryDays: 3 }]);
            setServicesChanged(true);
          }}><Plus aria-hidden="true" /> Ajouter une prestation</button>
        </section>
      </fieldset>
      <section id="realisations" className={styles.panel}>
        <div className={styles.panelHead}><span className={styles.marker}><FolderOpen aria-hidden="true" /></span>
          <div><h2>Réalisations</h2><p>Les éléments de votre portfolio enregistrés sur la plateforme.</p></div></div>
        {initial.portfolio.length ? <ul className={styles.portfolio}>{initial.portfolio.map(item => <li key={item.id}>{item.title}</li>)}</ul> :
          <div className={styles.blank}><Atelier motif="portfolio" width={86}/><p>Aucune réalisation enregistrée.</p></div>}
      </section>
      <div className={styles.saveBar}>
        <p>{initial.id ? "Vérifiez vos modifications avant de les enregistrer." : "La fiche deviendra visible dans l’annuaire après publication."}</p>
        <button type="submit" className={styles.primary} disabled={saving}><Save aria-hidden="true" />{saving ? "Enregistrement…" : initial.id ? "Enregistrer" : "Publier ma fiche"}</button>
      </div>
      {notice && <p className={styles.feedback} role={notice.error ? "alert" : "status"} data-error={notice.error}>{notice.message}</p>}
      <Link href="/freelances" className={styles.back}>Parcourir l’annuaire <ArrowRight aria-hidden="true" /></Link>
    </form>
  </>;
}
