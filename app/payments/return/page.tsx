"use client";
import {PurchaseSuccess} from "@/components/PurchaseSuccess";

// ============================================================
// FORTIA HUB — RETOUR DU FOURNISSEUR DE PAIEMENT
// ------------------------------------------------------------
// ⚠️ Cette page N'ACCORDE AUCUN DROIT. Elle affiche uniquement le
// statut réel renvoyé par le serveur, lui-même mis à jour par le
// webhook signé. Un retour navigateur ne vaut jamais confirmation.
// ============================================================

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Clock, XCircle, RotateCcw, Download } from "lucide-react";
import { downloadOrderReceipt } from "@/lib/services/receiptsClient";
import styles from "@/components/checkout.module.css";

interface OrderStatus {
  orderNumber: string;
  status: string;
  paymentStatus: "paid" | "pending" | "failed" | "refunded" | "cancelled";
  currency: string;
  totalMinor: number;
  items: { title: string; quantity: number; totalMinor: number; href?: string }[];
  payments: { provider: string; status: string; failureReason?: string }[];
}

function ReturnContent() {
  const searchParams = useSearchParams();
  const orderId = searchParams.get("order_id") || "";
  const token = searchParams.get("token") || "";
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [order, setOrder] = useState<OrderStatus | null>(null);
  const [message, setMessage] = useState("");
  const [needsLogin, setNeedsLogin] = useState(false);

  useEffect(() => {
    if (!orderId) {
      setState("error");
      setMessage("Numéro de commande manquant.");
      return;
    }
    let cancelled = false;
    // Jeton signé du return_url : la page fonctionne même sans cookie de
    // session (retour depuis un autre navigateur / WebView).
    const query = token ? `?token=${encodeURIComponent(token)}` : "";

    const load = () =>
      fetch(`/api/payments/status/${encodeURIComponent(orderId)}${query}`, {
        cache: "no-store",
      })
        .then((res) => res.json())
        .then((json) => {
          if (cancelled) return;
          if (!json?.success) {
            if (json?.code === "AUTH_REQUIRED") setNeedsLogin(true);
            setState("error");
            setMessage(json?.error || "Commande introuvable.");
            return;
          }
          setNeedsLogin(false);
          if(json.data.paymentStatus!=="pending")clearInterval(timer);
          setOrder(json.data);
          setState("ready");
        })
        .catch(() => {
          if (!cancelled) {
            setState("error");
            setMessage("Impossible de vérifier le paiement pour le moment.");
          }
        });
    load();
    const timer = setInterval(load, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [orderId, token]);

  const paid = order?.paymentStatus === "paid";
  useEffect(()=>{if(paid||order?.paymentStatus==="refunded")window.dispatchEvent(new Event("fortia:rights"))},[paid,orderId,order?.paymentStatus]);
  const pending = order?.paymentStatus === "pending";
  const failed = order?.paymentStatus === "failed" || order?.paymentStatus === "cancelled";
  const refunded = order?.paymentStatus === "refunded";
  const [receiptNotice, setReceiptNotice] = useState("");
  const [countdown, setCountdown] = useState(8);
  // Session présente dans CE contexte ? (retour depuis SasPay : parfois un
  // autre navigateur que l'application → pas de cookie de session.)
  const [authed, setAuthed] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => {
        if (!cancelled) setAuthed(res.ok);
      })
      .catch(() => {
        if (!cancelled) setAuthed(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Lien direct vers le premier produit/formation acheté. */
  const purchaseHref =
    order?.items.map((item) => item.href).find((href) => !!href) || "/library";

  /** Demande au serveur de revérifier le paiement chez le fournisseur. */
  const syncWithProvider = useCallback(() => {
    if (!orderId) return;
    fetch("/api/payments/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId, token: token || undefined }),
    }).catch(() => null);
  }, [orderId, token]);

  // Filet de sécurité CONTINU : tant que le paiement est en attente, on
  // redemande la vérification chez SasPay (webhook manquant ou retardé),
  // périodiquement et au retour sur l'onglet.
  useEffect(() => {
    if (!orderId || !pending) return;
    syncWithProvider();
    const timer = setInterval(syncWithProvider, 12000);
    const onVisible = () => {
      if (document.visibilityState === "visible") syncWithProvider();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [orderId, pending, syncWithProvider]);

  // Après confirmation : redirection automatique vers l'achat (annulable en
  // restant sur la page — le compte à rebours est affiché).
  useEffect(() => {
    // Redirection automatique UNIQUEMENT si la session est présente dans ce
    // contexte : sinon on atterrirait sur « Connectez-vous » (page d'accueil
    // du navigateur externe) alors que le paiement est bien réussi.
    if (!paid || authed !== true) return;
    setCountdown(8);
    const tick = setInterval(() => setCountdown((value) => Math.max(0, value - 1)), 1000);
    const redirect = setTimeout(() => {
      window.location.href = purchaseHref;
    }, 8000);
    return () => {
      clearInterval(tick);
      clearTimeout(redirect);
    };
  }, [paid, authed, purchaseHref]);

  return (
    <main className={styles.page + " " + styles.resultPage}>
      <section aria-labelledby="payment-return-title" className={styles.centerCard + " " + styles.resultCard}>
        <span
          className={styles.resultIcon} data-tone={paid ? "success" : failed ? "error" : refunded ? "info" : "warn"}
        >
          {paid ? (
            <PurchaseSuccess/>
          ) : failed ? (
            <XCircle aria-hidden="true" />
          ) : refunded ? (
            <RotateCcw aria-hidden="true" />
          ) : (
            <Clock aria-hidden="true" />
          )}
        </span>

        <div className="space-y-1.5">
          <h1 id="payment-return-title">
            {paid
              ? "Achat réussi !"
              : failed
                ? "Paiement non abouti"
                : refunded
                  ? "Commande remboursée"
                  : "Paiement en cours de vérification"}
          </h1>
          <p className={styles.caption}>
            {paid
              ? "Le fournisseur a confirmé la transaction. Vos accès sont disponibles dans votre espace membre."
              : failed
                ? "Aucun accès n'a été accordé. Vous pouvez réessayer depuis votre panier."
                : refunded
                  ? "Les droits liés à ce paiement ont été révoqués."
                  : "Nous attendons la confirmation signée du fournisseur. Cette page se met à jour automatiquement."}
          </p>
        </div>

        {state === "error" && (
          <p role="alert" className={styles.resultMessage} data-tone="error">
            {message}
          </p>
        )}

        {paid && authed === false && (
          <div className={styles.resultMessage} data-tone="success">
            <strong>
              Paiement réussi ✅ — revenez dans l&apos;application FORTIA HUB
            </strong>
            <p className={styles.caption}>
              Vous êtes actuellement dans le navigateur. Vos accès sont déjà actifs : ouvrez
              l&apos;application (ou votre bibliothèque) pour profiter de votre achat. Aucun
              nouveau paiement n&apos;est nécessaire.
            </p>
          </div>
        )}

        {needsLogin && orderId && (
          <div className={styles.resultMessage}>
            <p className="font-semibold">
              Connectez-vous pour retrouver cette commande, vos accès et votre reçu.
            </p>
            <Link
              href={`/login?next=${encodeURIComponent(
                `/payments/return?order_id=${encodeURIComponent(orderId)}${
                  token ? `&token=${encodeURIComponent(token)}` : ""
                }`
              )}`}
              className={styles.primary}
            >
              Se connecter
            </Link>
          </div>
        )}

        {order && (
          <dl className={styles.resultDetails}>
            <div>
              <dt>N° de commande</dt>
              <dd className="font-mono">{order.orderNumber}</dd>
            </div>
            <div>
              <dt>Montant</dt>
              <dd className="font-bold">
                {(order.totalMinor / 100).toFixed(2)} {order.currency}
              </dd>
            </div>
            {order.items.map((item, index) => (
              <div key={`${item.title}-${index}`} >
                <dt>{item.title}</dt>
                <dd>
                  {(item.totalMinor / 100).toFixed(2)} {order.currency}
                </dd>
              </div>
            ))}
          </dl>
        )}

        <div className={styles.actions}>
          {paid && <Link className={styles.secondary} href="/library">Voir ma bibliothèque</Link>}
          {paid && orderId && (
            <button
              type="button"
              onClick={async () => {
                const result = await downloadOrderReceipt(orderId, token || undefined);
                setReceiptNotice(result.ok ? "" : result.error || "Reçu indisponible.");
              }}
              className={styles.secondary}
            >
              <Download aria-hidden="true" />
              Télécharger mon reçu
            </button>
          )}
          {pending && orderId && (
            <button
              type="button"
              onClick={async () => {
                await fetch("/api/payments/cancel", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ orderId }),
                }).catch(() => null);
                window.location.reload();
              }}
              className={styles.remove} data-tone="error"
            >
              Annuler la commande
            </button>
          )}
          <Link
            href={paid ? (authed === false ? "/" : purchaseHref) : "/cart"}
            className={styles.primary}
          >
            {paid ? (authed === false ? "Ouvrir FORTIA HUB" : purchaseHref.endsWith("/learn")?"Commencer la formation":"Accéder à mon achat") : "Retour au panier"}
          </Link>
          {/* Lien « Accueil » masqué quand la session n'est pas présente ici :
              on ne renvoie pas l'utilisateur vers une page qui lui dirait
              « connectez-vous » alors que son paiement est réussi. */}
          {authed !== false && (
            <Link
              href="/"
              className={styles.secondary}
            >
              Accueil
            </Link>
          )}
        </div>

        {paid && authed === true && (
          <p className={styles.caption}>
            Redirection automatique vers votre achat dans {countdown} s…
          </p>
        )}
        {receiptNotice && <p role="status" className={styles.caption}>{receiptNotice}</p>}
      </section>
    </main>
  );
}

export default function PaymentReturnPage() {
  return (
    <Suspense
      fallback={
        <main className={styles.page + " " + styles.resultPage}>
          <span role="status" className={styles.caption}>Chargement du paiement...</span>
        </main>
      }
    >
      <ReturnContent />
    </Suspense>
  );
}

