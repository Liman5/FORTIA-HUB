"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, BadgeCheck, Check, Clock3, Facebook, Globe, Instagram, Linkedin,
  MessageCircle, Music2, Search, ShieldCheck, ShoppingBag, Sparkles, Store, Users, Youtube,
} from "lucide-react";
import { AuthScreen } from "@/app/login/AuthScreen";
import type { OnboardingAnswers, OnboardingIntent, OnboardingSource } from "@/lib/data/registrationOnboarding";
import styles from "./RegistrationOnboarding.module.css";

const SOURCE_CHOICES = [
  { id: "facebook", label: "Facebook", Icon: Facebook },
  { id: "instagram", label: "Instagram", Icon: Instagram },
  { id: "tiktok", label: "TikTok", Icon: Music2 },
  { id: "whatsapp", label: "WhatsApp", Icon: MessageCircle },
  { id: "youtube", label: "YouTube", Icon: Youtube },
  { id: "linkedin", label: "LinkedIn", Icon: Linkedin },
  { id: "search", label: "Google / recherche", Icon: Search },
  { id: "recommendation", label: "Une connaissance", Icon: Users },
  { id: "other", label: "Autre", Icon: Globe },
] as const;

export default function RegistrationOnboarding({ onFinish }: { onFinish: (verifyNow: boolean) => void }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [intent, setIntent] = useState<OnboardingIntent>();
  const [source, setSource] = useState<OnboardingSource>();
  const [verifyNow, setVerifyNow] = useState(false);
  const [finished, setFinished] = useState(false);
  const done = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (step === 2) content.current?.focus({ preventScroll: true });
  }, [step]);

  function finish(verify: boolean) {
    if (done.current) return;
    done.current = true;
    setFinished(true);
    const answers: OnboardingAnswers = {
      ...(intent && { intent }),
      ...(source && { source }),
    };
    if (intent || source) {
      // Optional answers only. keepalive lets navigation proceed immediately,
      // even if the connection is slow or the request cannot be stored.
      try {
        void fetch("/api/auth/onboarding", {
          method: "POST",
          credentials: "same-origin",
          keepalive: true,
          headers: { "Content-Type": "application/json", "X-Fortia-Onboarding": "1" },
          body: JSON.stringify(answers),
        }).catch(() => {});
      } catch { /* Do not block access to the account. */ }
    }
    onFinish(verify);
  }

  function chooseIntent(choice: OnboardingIntent) {
    setIntent(choice);
    setVerifyNow(false);
  }

  return (
    <AuthScreen
      title={step === 1 ? "Bienvenue sur Fortia Hub !" : "Un dernier petit détail"}
      description={step === 1
        ? "Qu’aimeriez-vous faire pour commencer ? Vous pourrez changer d’activité plus tard."
        : "Comment avez-vous découvert Fortia Hub ? Votre réponse nous aide à comprendre comment vous nous avez trouvés."}
      step={`Votre compte est créé · Étape ${step}/2`}
      footer={<p className={styles.footerText}><ShieldCheck size={16} aria-hidden="true" /> Questions facultatives, sans effet sur vos droits d’accès.</p>}
    >
      <div className={styles.topline}>
        <div className={styles.progress} role="progressbar" aria-label="Étapes de bienvenue" aria-valuenow={step} aria-valuemin={0} aria-valuemax={2}>
          <span /><span data-active={step === 2} />
        </div>
        <button className={styles.skip} type="button" onClick={() => finish(false)} disabled={finished}>
          Passer <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.stepContent} key={step} ref={content} tabIndex={-1} aria-label={step === 1 ? "Choix de votre activité" : "Source de découverte"}>
        {step === 1 ? <>
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>Je souhaite...</legend>
            <div className={styles.intentGrid}>
              <label className={styles.intentCard} data-selected={intent === "client"}>
                <input type="radio" name="onboarding-intent" checked={intent === "client"} onChange={() => chooseIntent("client")} />
                <span className={styles.intentIcon} data-kind="client"><ShoppingBag size={29} aria-hidden="true" /></span>
                <span className={styles.choiceText}><strong>Être client</strong><small>Apprendre, acheter des produits et découvrir les services.</small></span>
                <span className={styles.check} aria-hidden="true">{intent === "client" && <Check size={15} />}</span>
              </label>
              <label className={styles.intentCard} data-selected={intent === "seller"}>
                <input type="radio" name="onboarding-intent" checked={intent === "seller"} onChange={() => chooseIntent("seller")} />
                <span className={styles.intentIcon} data-kind="seller"><Store size={30} aria-hidden="true" /></span>
                <span className={styles.choiceText}><strong>Devenir vendeur</strong><small>Proposer des produits numériques, développer mon activité.</small></span>
                <span className={styles.check} aria-hidden="true">{intent === "seller" && <Check size={15} />}</span>
              </label>
            </div>
          </fieldset>
          {intent === "seller" && <fieldset className={styles.verification}>
            <legend className={styles.legend}><BadgeCheck size={18} aria-hidden="true" /> Vérification du compte</legend>
            <p>Vous pouvez démarrer maintenant ou plus tard depuis votre compte. L’activité de vente reste soumise à la validation de votre dossier.</p>
            <div className={styles.verifyGrid}>
              <label className={styles.verifyChoice} data-selected={verifyNow}>
                <input type="radio" name="onboarding-verification" checked={verifyNow} onChange={() => setVerifyNow(true)} />
                <ShieldCheck size={20} aria-hidden="true" /> Vérifier maintenant
                <span className={styles.check} aria-hidden="true">{verifyNow && <Check size={14} />}</span>
              </label>
              <label className={styles.verifyChoice} data-selected={!verifyNow}>
                <input type="radio" name="onboarding-verification" checked={!verifyNow} onChange={() => setVerifyNow(false)} />
                <Clock3 size={20} aria-hidden="true" /> Plus tard
                <span className={styles.check} aria-hidden="true">{!verifyNow && <Check size={14} />}</span>
              </label>
            </div>
          </fieldset>}
          <div className={styles.subtle}><Sparkles size={16} aria-hidden="true" /> Freelance ou formateur ? Activez ces activités depuis votre profil quand vous le souhaitez.</div>
          <div className={styles.actions}>
            <button className={styles.primary} disabled={!intent || finished} type="button" onClick={() => setStep(2)}>
              Continuer <ArrowRight size={20} aria-hidden="true" />
            </button>
            <button className={styles.secondary} disabled={finished} type="button" onClick={() => finish(false)}>Aller à mon espace</button>
          </div>
        </> : <>
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>Choisissez une réponse (facultatif)</legend>
            <div className={styles.sourceGrid}>
              {SOURCE_CHOICES.map(({ id, label, Icon }) =>
                <label key={id} className={styles.sourceCard} data-selected={source === id}>
                  <input type="radio" name="onboarding-source" checked={source === id} onChange={() => setSource(id)} />
                  <Icon size={20} aria-hidden="true" />
                  <span>{label}</span>
                  <span className={styles.check} aria-hidden="true">{source === id && <Check size={14} />}</span>
                </label>)}
            </div>
          </fieldset>
          <div className={styles.actions}>
            <button className={styles.primary} disabled={finished} type="button" onClick={() => finish(intent === "seller" && verifyNow)}>
              {intent === "seller" && verifyNow ? "Commencer ma vérification" : "Accéder à mon espace"}
              <ArrowRight size={20} aria-hidden="true" />
            </button>
            <div className={styles.bottomActions}>
              <button className={styles.secondary} disabled={finished} type="button" onClick={() => setStep(1)}><ArrowLeft size={17} aria-hidden="true" /> Retour</button>
              <button className={styles.secondary} disabled={finished} type="button" onClick={() => finish(intent === "seller" && verifyNow)}>Ignorer cette question</button>
            </div>
          </div>
        </>}
      </div>
    </AuthScreen>
  );
}
