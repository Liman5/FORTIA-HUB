"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { normalizeSeasonalCampaign } from "@/lib/data/seasonalCampaign";
import { useAppStore } from "@/lib/store/AppStore";
import { campaignCountdown, campaignLook, campaignSessionKey, CAMPAIGN_PATH } from "./campaignPresentation";
import { CampaignArtwork } from "./CampaignArtwork";
import styles from "./SeasonalCampaign.module.css";

const opened = new Set<string>();

export function HomeCampaign() {
  const { platformLoaded, siteContent } = useAppStore();
  const campaign = normalizeSeasonalCampaign((siteContent as { seasonalCampaign?: unknown } | null)?.seasonalCampaign);
  if (!platformLoaded || !campaign.enabled || campaign.event === "off") return null;
  return (
    <>
      <Link href={CAMPAIGN_PATH} className={styles.homeLink} data-home-campaign-link data-campaign-theme={campaign.event}>
        <Sparkles size={16} aria-hidden="true" />
        <span>{campaignLook[campaign.event].label}</span>
        <ArrowRight size={16} aria-hidden="true" />
      </Link>
      {campaign.showHomeIntro && <HomeCampaignDialog campaign={campaign} key={campaignSessionKey(campaign)} />}
    </>
  );
}

function HomeCampaignDialog({ campaign }: { campaign: ReturnType<typeof normalizeSeasonalCampaign> }) {
  const key = campaignSessionKey(campaign);
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [active, setActive] = useState(false);
  const [remaining, setRemaining] = useState(5);
  const [finished, setFinished] = useState(false);
  const look = campaignLook[campaign.event];

  useEffect(() => {
    let seen = opened.has(key);
    try { seen ||= sessionStorage.getItem(key) === "1"; } catch { /* session protection remains in memory */ }
    if (seen || !dialog.current || typeof dialog.current.showModal !== "function") return;
    // A deferred entry avoids duplicate modal handling in React Strict Mode.
    const start = window.setTimeout(() => {
      const modal = dialog.current;
      if (!modal || modal.open) return;
      const focused = document.activeElement;
      returnFocus.current = focused instanceof HTMLElement && focused !== document.body
        ? focused : document.querySelector<HTMLElement>("[data-home-campaign-link]");
      try { modal.showModal(); } catch { return; }
      try { sessionStorage.setItem(key, "1"); } catch { /* private browsing */ }
      opened.add(key);
      setActive(true);
    }, 0);
    return () => window.clearTimeout(start);
  }, [key]);

  useEffect(() => {
    if (!active || finished) return;
    const started = Date.now();
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    function tick() {
      const seconds = campaignCountdown(started, Date.now(), motion.matches);
      setRemaining(seconds);
      if (!seconds) setFinished(true);
    }
    tick();
    const timer = window.setInterval(tick, 200);
    motion.addEventListener("change", tick);
    return () => {
      window.clearInterval(timer);
      motion.removeEventListener("change", tick);
    };
  }, [active, finished]);

  function close() {
    dialog.current?.close();
    setActive(false);
    returnFocus.current?.focus({ preventScroll: true });
  }

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="campaign-intro-title" onCancel={(event) => { event.preventDefault(); close(); }}>
      <div className={styles.dialogInner} data-campaign-theme={campaign.event}>
        <CampaignArtwork event={campaign.event} imageUrl={campaign.imageUrl} priority />
        <div className={styles.dialogCopy}>
          <p className={styles.eyebrow}>{look.label}</p>
          <h2 id="campaign-intro-title">{campaign.title || look.title}</h2>
          <p>{look.detail}</p>
          <div className={styles.actions}>
            <Link href={CAMPAIGN_PATH} className={styles.primary} onClick={close} autoFocus>Voir la sélection <ArrowRight size={17} aria-hidden="true" /></Link>
            <button type="button" className={styles.secondary} disabled={!finished} onClick={close}>
              Passer{!finished && <span aria-hidden="true"> · {remaining} s</span>}
            </button>
          </div>
          <p className={styles.srOnly} aria-live="polite">{finished ? "Vous pouvez maintenant passer cette introduction." : "Le bouton Passer sera disponible dans cinq secondes. Vous pouvez aussi fermer avec la touche Échap."}</p>
        </div>
      </div>
    </dialog>
  );
}
