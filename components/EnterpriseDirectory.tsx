"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Building2, Globe, Mail, Phone, Search, ShieldCheck, X } from "lucide-react";
import type { EnterpriseProfile, RegistrationFeeConfig } from "../types";
import { OptimizedImage } from "./OptimizedImage";
import styles from "./explore/Explore.module.css";

interface Props {
  enterprises: EnterpriseProfile[];
  feeConfig: RegistrationFeeConfig;
  onOpenKycModal: () => void;
  hideKycCta?: boolean;
  loading?: boolean;
}

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const money = (value: number, currency: "USD" | "XOF") => new Intl.NumberFormat("fr-FR", { style: "currency", currency }).format(value);

function safeWebUrl(value?: string) {
  if (!value) return;
  try {
    const url = new URL(value);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) return url.href;
  } catch {
    // User-entered URLs that are incomplete or use another protocol are not clickable.
  }
}
function EnterpriseIdentity({ entry }: { entry: EnterpriseProfile }) {
  return <div className={styles.identity}>
    <OptimizedImage src={entry.logo} alt="" fallbackCategory={entry.sector} className={styles.logo} />
    <div>
      <span className={styles.eyebrow}>{[entry.sector, entry.country].filter(Boolean).join(" · ") || "Entreprise"}</span>
      <h2>{entry.companyName}</h2>
      {!!entry.tagline && <p>{entry.tagline}</p>}
    </div>
    {entry.verifiedDocuments && entry.badge === "gold" && <span className={styles.tagGold}><ShieldCheck size={14} aria-hidden="true" /> Vérifiée</span>}
  </div>;
}

function Details({ entry, onClose }: { entry: EnterpriseProfile; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
    return () => { if (el?.open) el.close(); };
  }, []);
  const website = safeWebUrl(entry.website);
  const email = /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(entry.contactEmail || "") ? entry.contactEmail : "";
  const phone = /^[\d+().\s-]+$/.test(entry.contactPhone || "") ? entry.contactPhone.replace(/[^\d+]/g, "") : "";
  return <dialog ref={dialog} className={styles.detail} aria-labelledby="fortia-enterprise-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <article className={styles.detailInner}>
      <header className={styles.detailTop}><strong id="fortia-enterprise-title">Fiche entreprise</strong>
        <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Fermer la fiche"><X size={21} /></button></header>
      <div className={styles.readerBody}>
        <EnterpriseIdentity entry={entry} />
        {entry.description && <p className={styles.paragraph}>{entry.description}</p>}
        {!!entry.offeredServices?.length && <section><h3>Services proposés</h3><ul className={styles.detailsList}>
          {entry.offeredServices.map((item, index) => <li key={item.title + index}>
            <strong>{item.title}</strong>{item.description && <p>{item.description}</p>}
            {Number.isFinite(item.startingPrice) && item.startingPrice > 0 && <small>À partir de {money(item.startingPrice, "USD")}</small>}
          </li>)}
        </ul></section>}
        {!!entry.team?.length && <section><h3>Équipe</h3><ul className={styles.detailsList}>
          {entry.team.map((member, index) => <li key={member.name + index}>{member.name}</li>)}
        </ul></section>}
        {!!entry.portfolio?.length && <section><h3>Réalisations</h3><div className={styles.grid}>
          {entry.portfolio.map((item, index) => <figure className={styles.portfolio} key={item.title + index}>
            {item.image && <OptimizedImage src={item.image} alt="" className={styles.portfolioImage} />}
            <figcaption><strong>{item.title}</strong>{item.category && <span> · {item.category}</span>}</figcaption>
          </figure>)}
        </div></section>}
        {(email || phone || website) && <section><h3>Coordonnées professionnelles</h3><div className={styles.chips}>
          {email && <a className={styles.secondary} href={"mailto:" + email}><Mail size={16} /> Écrire</a>}
          {phone && <a className={styles.secondary} href={"tel:" + phone}><Phone size={16} /> Appeler</a>}
          {website && <a className={styles.secondary} href={website} target="_blank" rel="noopener noreferrer"><Globe size={16} /> Visiter le site</a>}
        </div></section>}
      </div>
    </article>
  </dialog>;
}

export function EnterpriseDirectory({ enterprises, feeConfig, onOpenKycModal, hideKycCta, loading }: Props) {
  const [selected, setSelected] = useState<EnterpriseProfile | null>(null);
  const [query, setQuery] = useState("");
  const [sector, setSector] = useState("");
  const sectors = Array.from(new Set(enterprises.map((e) => e.sector).filter(Boolean))).sort((a, b) => a.localeCompare(b, "fr"));
  const q = normalize(query.trim());
  const filtered = enterprises.filter((e) => (!sector || e.sector === sector) &&
    (!q || normalize([e.companyName, e.description, e.tagline, e.sector, e.country, ...(e.offeredServices || []).map((s) => s.title)].filter(Boolean).join(" ")).includes(q)));
  return <section className={styles.page} id="enterprise-section" aria-labelledby="fortia-enterprises-title">
    <header className={styles.hero}>
      <div><span className={styles.eyebrow}>Partenaires professionnels</span>
        <h1 id="fortia-enterprises-title">Annuaire des entreprises</h1>
        <p>Explorez les entreprises et agences présentes sur Fortia Hub. Consultez leurs services et leurs réalisations.</p></div>
      <Building2 className={styles.heroIcon} aria-hidden="true" />
    </header>
    <div className={styles.toolbar}>
      <label className={styles.search}><Search size={21} aria-hidden="true" /><input type="search" placeholder="Nom, activité, pays…" aria-label="Rechercher une entreprise" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      {!!sectors.length && <div className={styles.chips} aria-label="Secteurs">
        {["", ...sectors].map((s) => <button key={s} type="button" className={styles.filter} aria-pressed={sector === s} onClick={() => setSector(s)}>{s || "Tous les secteurs"}</button>)}
      </div>}
    </div>
    {loading ? <p className={styles.empty} role="status">Chargement des entreprises…</p> :
      !filtered.length ? <div className={styles.empty}><Building2 size={26} aria-hidden="true" /><h2>{q || sector ? "Aucune entreprise ne correspond" : "Aucune entreprise dans l’annuaire pour le moment"}</h2>
        {(q || sector) && <button className={styles.secondary} type="button" onClick={() => { setQuery(""); setSector(""); }}>Effacer les filtres</button>}</div> :
        <div className={styles.grid}>{filtered.map((entry) => <article className={styles.card} key={entry.id}>
          <div className={styles.cardBody}>
            <EnterpriseIdentity entry={entry} />
            {entry.description && <p className={styles.clamp}>{entry.description}</p>}
            {!!entry.offeredServices?.length && <div className={styles.chips}>{entry.offeredServices.slice(0, 3).map((item, index) => <span className={styles.tag} key={item.title + index}>{item.title}</span>)}</div>}
            <button className={styles.action} type="button" onClick={() => setSelected(entry)} aria-label={"Voir l’entreprise " + entry.companyName}>Voir la fiche <ArrowRight size={17} /></button>
          </div>
        </article>)}</div>}
    {!hideKycCta && <aside className={styles.businessCta} aria-label="Inscription des entreprises">
      <div><h2>Vous représentez une entreprise ?</h2>
        <p>{feeConfig.feeEnabled && (feeConfig.enterpriseFeeFcfa > 0 || feeConfig.enterpriseFeeUsd > 0)
          ? "Frais de vérification : " + [feeConfig.enterpriseFeeFcfa > 0 ? money(feeConfig.enterpriseFeeFcfa, "XOF") : "", feeConfig.enterpriseFeeUsd > 0 ? money(feeConfig.enterpriseFeeUsd, "USD") : ""].filter(Boolean).join(" / ")
          : "Soumettez votre dossier pour demander le badge entreprise."}</p></div>
      <button className={styles.primary} type="button" onClick={onOpenKycModal}><ShieldCheck size={17} /> Demander la vérification</button>
    </aside>}
    {selected && <Details entry={selected} onClose={() => setSelected(null)} />}
  </section>;
}
