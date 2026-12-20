import Link from "next/link";
import { ArrowLeft, CirclePause, ReceiptText } from "lucide-react";
import styles from "@/components/checkout.module.css";

export const metadata = { title: "Paiement interrompu | Fortia Hub" };

export default function PaymentCancelPage() {
  return (
    <main className={styles.page + " " + styles.resultPage}>
      <section aria-labelledby="payment-cancel-title" className={styles.centerCard + " " + styles.resultCard}>
        <span className={styles.resultIcon} data-tone="warn">
          <CirclePause aria-hidden="true" />
        </span>
        <span className={styles.eyebrow}>Paiement Fortia Hub</span>
        <h1 id="payment-cancel-title">Paiement interrompu</h1>
        <p>
          Ce retour ne confirme pas le statut du paiement. Si votre opérateur indique un débit,
          vérifiez vos commandes avant de réessayer.
        </p>
        <div className={styles.actions}>
          <Link href="/cart" className={styles.primary}>
            <ArrowLeft aria-hidden="true" /> Retour au panier
          </Link>
          <Link href="/library" className={styles.secondary}>
            <ReceiptText aria-hidden="true" /> Ouvrir ma bibliothèque
          </Link>
        </div>
      </section>
    </main>
  );
}
