"use client";

import { BookOpen, Package, Receipt } from "lucide-react";
import styles from "./FortiaQuote.module.css";
import { canPayChatQuote, quoteMoney, quoteNames, quoteStatus } from "./quotePresentation";

interface QuoteCardProps {
  quote: {
    title: string;
    targetType: "course" | "product";
    originalMinor: number;
    finalMinor: number;
    currency: string;
    status: string;
    paidAt?: string | null;
  };
  mine: boolean;
  myName?: string;
  otherName?: string;
  createdAt?: string;
  loading?: boolean;
  onPay?: () => void;
}

export function FortiaQuoteCard({ quote, mine, myName, otherName, createdAt, loading, onPay }: QuoteCardProps) {
  const status = quoteStatus(quote.status);
  const names = quoteNames(mine, myName, otherName);
  const ItemIcon = quote.targetType === "product" ? Package : BookOpen;
  const type = quote.targetType === "product" ? "Produit numérique" : "Formation";
  const reduction = Math.max(0, quote.originalMinor - quote.finalMinor);
  const paid = quote.status === "paid";
  const stamp = paid ? quote.paidAt : createdAt;
  const date = stamp ? new Date(stamp) : null;
  const caption = date && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("fr-FR", {dateStyle: "medium"}).format(date) : "";
  return (
    <article className={styles.card} aria-label={paid ? "Devis réglé" : "Devis Fortia Hub"}>
      <header className={styles.cardHeader}>
        <span className={styles.documentIcon}><Receipt size={19} aria-hidden="true" /></span>
        <div><p className={styles.eyebrow}>Fortia Hub</p><h3>{paid ? "Devis réglé" : "Devis"}</h3></div>
        <span className={styles.status} data-mood={status.mood}>{status.label}</span>
      </header>
      <dl className={styles.people}><div><dt>Émis par</dt><dd>{names.sender}</dd></div><div><dt>Destinataire</dt><dd>{names.recipient}</dd></div></dl>
      <div className={styles.lineItem}>
        <span className={styles.itemIcon}><ItemIcon size={19} aria-hidden="true" /></span>
        <div><p className={styles.eyebrow}>{type} · 1 accès</p><strong>{quote.title}</strong></div>
        <strong className={styles.linePrice}>{quoteMoney(quote.originalMinor, quote.currency)}</strong>
      </div>
      <dl className={styles.sum}>
        {reduction > 0 && <div><dt>Remise</dt><dd>− {quoteMoney(reduction, quote.currency)}</dd></div>}
        <div className={styles.total}><dt>{paid ? "Total réglé" : "Total du devis"}</dt><dd>{quoteMoney(quote.finalMinor, quote.currency)}</dd></div>
      </dl>
      {caption && <p className={styles.caption}>{paid ? "Paiement confirmé le" : "Émis le"} <time dateTime={stamp || undefined}>{caption}</time></p>}
      {canPayChatQuote(quote.status, mine) && onPay && <button className={styles.primary} type="button" disabled={loading} onClick={onPay}>{loading ? "Ouverture du paiement…" : "Régler le devis"}</button>}
      {quote.status === "pending" && mine && <p className={styles.caption}>En attente du paiement du destinataire.</p>}
      {quote.status === "ordered" && <p className={styles.caption}>La plateforme attend la confirmation du paiement.</p>}
      {paid && <p className={styles.caption}>Ce devis confirme le statut du paiement. Il ne remplace pas le reçu.</p>}
    </article>
  );
}
