"use client";

import Link from "next/link";
import { ArrowLeft, BookOpen, BriefcaseBusiness, CheckCircle2, CircleAlert, GraduationCap, Loader2, ShieldCheck, ShoppingBag } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./AuthScreen.module.css";

export function AuthScreen({ title, description, step, children, footer }: { title: string; description: string; step?: string; children: ReactNode; footer: ReactNode }) {
  return <main className={styles.page}>
    <div className={styles.wrap}>
      <Link href="/home" className={styles.back}><ArrowLeft aria-hidden="true" size={18} /> Retour à l’accueil</Link>
      <div className={styles.layout}>
        <aside className={styles.brand} aria-label="Fortia Hub">
          <div className={styles.brandLockup}><img src="/pwa-192x192.png" alt="" width={72} height={72} decoding="async" /><span className={styles.brandName}>FORTIA <b>HUB</b><small>Apprendre. Bâtir. Réussir.</small></span></div>
          <div className={styles.brandContent}>
            <strong>Apprendre.<br />Bâtir. Réussir.</strong>
            <p>Vos formations, vos achats et vos espaces professionnels au même endroit.</p>
            <ul>
              <li><GraduationCap aria-hidden="true" /> Formations et progression</li>
              <li><ShoppingBag aria-hidden="true" /> Boutique et bibliothèque</li>
              <li><BriefcaseBusiness aria-hidden="true" /> Espaces professionnels</li>
            </ul>
          </div>
        </aside>
        <section className={styles.card} aria-labelledby="fortia-auth-title">
          <header className={styles.heading}>
            <span className={styles.kicker}>{step ?? "Espace membre"}</span>
            <h1 id="fortia-auth-title">{title}</h1>
            <p>{description}</p>
          </header>
          {children}
          <footer className={styles.footer}>{footer}</footer>
        </section>
      </div>
    </div>
  </main>;
}
export function AuthMessages({ error, success }: { error: string | null; success: string | null }) {
  return <>
    {error && <p role="alert" className={styles.notice} data-tone="error"><CircleAlert size={19} aria-hidden="true" /> <span>{error}</span></p>}
    {success && <p role="status" className={styles.notice} data-tone="success"><CheckCircle2 size={19} aria-hidden="true" /> <span>{success}</span></p>}
  </>;
}
export function CodeInfo({ children }: { children: ReactNode }) {
  return <p className={styles.notice}><ShieldCheck size={19} aria-hidden="true" /><span>{children}</span></p>;
}
export function BusyIcon() { return <Loader2 className={styles.spinner} size={18} aria-hidden="true" />; }
export function PasswordHelp() { return <><BookOpen aria-hidden="true" size={15} /> Mot de passe oublié ?</>; }
