"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarDays, Save } from "lucide-react";
import { useAppStore } from "@/lib/store/AppStore";
import { apiWritePlatform } from "@/lib/services/platformWrite";
import {
  CAMPAIGN_TITLE_LIMIT,
  CAMPAIGN_URL_LIMIT,
  isCampaignImageUrl,
  isCampaignCtaHref,
  isSeasonalEvent,
  normalizeSeasonalCampaign,
  type SeasonalCampaign,
  type SeasonalEvent,
} from "@/lib/data/seasonalCampaign";

const EVENTS: { id: SeasonalEvent; label: string }[] = [
  { id: "off", label: "Aucun événement" },
  { id: "noel", label: "Noël" },
  { id: "halloween", label: "Halloween" },
  { id: "1er-mai", label: "Fête du Travail · 1er mai" },
];

export function AdminSeasonalCampaign() {
  const { siteContent, refreshPlatformData } = useAppStore();
  const current = normalizeSeasonalCampaign(siteContent?.seasonalCampaign);
  const [draft, setDraft] = useState<SeasonalCampaign | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const values = draft ?? current;
  const selectedEvent = values.event !== "off";

  function edit<K extends keyof SeasonalCampaign>(field: K, value: SeasonalCampaign[K]) {
    setDraft((previous) => ({ ...(previous ?? current), [field]: value }));
    setNotice(null);
  }

  async function save() {
    const image = values.imageUrl.trim();
    const cta = values.ctaHref.trim();
    if (image && !isCampaignImageUrl(image)) {
      setNotice({ error: true, text: "Indiquez une URL d’image HTTPS ou un chemin du site (ex. /images/campagne.webp)." });
      return;
    }
    if (cta && !isCampaignCtaHref(cta)) {
      setNotice({ error: true, text: "Choisissez un catalogue ou la fiche d’une formation ou d’un produit." });
      return;
    }

    setNotice(null);
    setBusy(true);
    try {
      const record = normalizeSeasonalCampaign(values);
      const result = await apiWritePlatform("save-seasonal-campaign", { ...record });
      if (!result.success) {
        setNotice({ error: true, text: result.error || "Impossible d’enregistrer la campagne. Réessayez." });
        return;
      }
      setDraft(record);
      setNotice({ error: false, text: record.event === "off" ? "Campagne désactivée." : "Réglages de la campagne enregistrés." });
      await refreshPlatformData(true).catch(() => null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ibx-card space-y-4 p-4 sm:p-5" aria-labelledby="seasonal-campaign-title">
      <div className="flex items-start gap-3">
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--ibx-accent-soft)] text-[var(--ibx-accent-strong)]" aria-hidden="true">
          <CalendarDays className="h-4 w-4" />
        </span>
        <div>
          <h4 className="ibx-h3" id="seasonal-campaign-title">Campagne saisonnière</h4>
          <p className="ibx-small mt-1">Choisissez un événement, puis décidez séparément où l’afficher. Vos réglages sont publics après enregistrement.</p>
        </div>
      </div>

      <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="ibx-label flex min-w-0 flex-col gap-1">
          Événement
          <select className="ibx-input" value={values.event} onChange={(e) => {
            const value = e.target.value;
            if (isSeasonalEvent(value)) edit("event", value);
          }}>
            {EVENTS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="ibx-label flex min-w-0 flex-col gap-1">
          Titre de la page
          <input className="ibx-input" type="text" value={values.title} onChange={(e) => edit("title", e.target.value)} maxLength={CAMPAIGN_TITLE_LIMIT} placeholder="Laisser vide pour le titre de l’événement" />
        </label>
        <label className="ibx-label flex min-w-0 flex-col gap-1">
          URL de la photo
          <input className="ibx-input" type="text" inputMode="url" value={values.imageUrl} onChange={(e) => edit("imageUrl", e.target.value)} maxLength={CAMPAIGN_URL_LIMIT} placeholder="https://… ou /images/campagne.webp" />
        </label>
        <label className="ibx-label flex min-w-0 flex-col gap-1">
          Destination du bouton
          <input className="ibx-input" type="text" inputMode="url" value={values.ctaHref} onChange={(e) => edit("ctaHref", e.target.value)} maxLength={CAMPAIGN_URL_LIMIT} placeholder="/academy ou /course/ma-formation" />
          <span className="ibx-tiny">Catalogue ou fiche publiée. Laissez vide pour la destination par défaut.</span>
        </label>
      </fieldset>

      <fieldset disabled={busy || !selectedEvent} className="ibx-card-muted grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-3">
        <legend className="ibx-label px-1">Affichage public</legend>
        <label className="ibx-small flex items-start gap-2">
          <input className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ibx-accent)]" type="checkbox" checked={selectedEvent && values.enabled} onChange={(e) => edit("enabled", e.target.checked)} />
          Activer la page de campagne
        </label>
        <label className="ibx-small flex items-start gap-2">
          <input className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ibx-accent)]" type="checkbox" checked={selectedEvent && values.showHomeIntro} disabled={!values.enabled} onChange={(e) => edit("showHomeIntro", e.target.checked)} />
          Afficher l’intro sur l’accueil
        </label>
        <label className="ibx-small flex items-start gap-2">
          <input className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ibx-accent)]" type="checkbox" checked={selectedEvent && values.decorateNavbar} onChange={(e) => edit("decorateNavbar", e.target.checked)} />
          Décorer la barre de navigation
        </label>
      </fieldset>

      <div className="flex flex-wrap items-center gap-2.5">
        <button type="button" className="ibx-btn ibx-btn-primary inline-flex items-center gap-2" onClick={save} disabled={busy}>
          <Save className="h-4 w-4" aria-hidden="true" /> {busy ? "Enregistrement…" : "Enregistrer la campagne"}
        </button>
        {current.enabled && <Link className="ibx-btn ibx-btn-secondary" href="/campagne">Voir la page publique</Link>}
      </div>
      {notice && <p className="ibx-small" role={notice.error ? "alert" : "status"}>{notice.text}</p>}
    </section>
  );
}
