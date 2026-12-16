"use client";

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
import { CheckCircle2, Clock, XCircle, RotateCcw, Download } from "lucide-react";
import { downloadOrderReceipt } from "@/lib/services/receiptsClient";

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
    <main className="min-h-screen bg-[#021231] text-white flex items-center justify-center px-4 py-10">
      <section className="w-full max-w-lg rounded-3xl bg-[#011D46] border border-slate-700/60 p-6 sm:p-8 space-y-5 text-center">
        <span
          className={`w-16 h-16 mx-auto rounded-2xl flex items-center justify-center border ${
            paid
              ? "bg-emerald-500/15 border-emerald-500/40"
              : failed
                ? "bg-red-500/15 border-red-500/40"
                : "bg-amber-500/15 border-amber-500/40"
          }`}
        >
          {paid ? (
            <CheckCircle2 className="w-8 h-8 text-emerald-400" />
          ) : failed ? (
            <XCircle className="w-8 h-8 text-red-400" />
          ) : refunded ? (
            <RotateCcw className="w-8 h-8 text-blue-400" />
          ) : (
            <Clock className="w-8 h-8 text-amber-400" />
          )}
        </span>

        <div className="space-y-1.5">
          <h1 className="text-xl font-black">
            {paid
              ? "Paiement confirmé"
              : failed
                ? "Paiement non abouti"
                : refunded
                  ? "Commande remboursée"
                  : "Paiement en cours de vérification"}
          </h1>
          <p className="text-xs text-slate-300 leading-relaxed">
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
          <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl p-3">
            {message}
          </p>
        )}

        {paid && authed === false && (
          <div className="space-y-2 rounded-2xl bg-[#021231] border border-emerald-500/30 p-4 text-left">
            <p className="text-[11px] font-bold text-emerald-300">
              Paiement réussi ✅ — revenez dans l&apos;application FORTIA HUB
            </p>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Vous êtes actuellement dans le navigateur. Vos accès sont déjà actifs : ouvrez
              l&apos;application (ou votre bibliothèque) pour profiter de votre achat. Aucun
              nouveau paiement n&apos;est nécessaire.
            </p>
          </div>
        )}

        {needsLogin && orderId && (
          <div className="space-y-2 rounded-2xl bg-[#021231] border border-[#D69E25]/30 p-4">
            <p className="text-[11px] text-slate-300 font-semibold">
              Connectez-vous pour retrouver cette commande, vos accès et votre reçu.
            </p>
            <Link
              href={`/login?next=${encodeURIComponent(
                `/payments/return?order_id=${encodeURIComponent(orderId)}${
                  token ? `&token=${encodeURIComponent(token)}` : ""
                }`
              )}`}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#D69E25] text-[#021231] font-black text-xs hover:bg-amber-400 transition"
            >
              Se connecter
            </Link>
          </div>
        )}

        {order && (
          <dl className="rounded-2xl bg-[#021231] border border-slate-700/60 p-4 text-left text-xs space-y-2">
            <div className="flex justify-between gap-3 border-b border-slate-700/60 pb-2">
              <dt className="text-slate-400">N° de commande</dt>
              <dd className="font-mono font-bold text-[#D69E25]">{order.orderNumber}</dd>
            </div>
            <div className="flex justify-between gap-3 border-b border-slate-700/60 pb-2">
              <dt className="text-slate-400">Montant</dt>
              <dd className="font-bold">
                {(order.totalMinor / 100).toFixed(2)} {order.currency}
              </dd>
            </div>
            {order.items.map((item, index) => (
              <div key={`${item.title}-${index}`} className="flex justify-between gap-3">
                <dt className="text-slate-300 line-clamp-1">{item.title}</dt>
                <dd className="text-slate-400">
                  {(item.totalMinor / 100).toFixed(2)} {order.currency}
                </dd>
              </div>
            ))}
          </dl>
        )}

        <div className="flex flex-col sm:flex-row gap-2 justify-center">
          {paid && orderId && (
            <button
              type="button"
              onClick={async () => {
                const result = await downloadOrderReceipt(orderId, token || undefined);
                setReceiptNotice(result.ok ? "" : result.error || "Reçu indisponible.");
              }}
              className="px-4 py-3 rounded-xl border border-[#D69E25]/50 text-[#D69E25] font-black text-xs hover:bg-[#D69E25]/10 transition inline-flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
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
              className="px-4 py-3 rounded-xl border border-red-500/40 text-red-300 font-bold text-xs hover:bg-red-500/10 transition"
            >
              Annuler la commande
            </button>
          )}
          <Link
            href={paid ? (authed === false ? "/" : purchaseHref) : "/cart"}
            className="px-4 py-3 rounded-xl bg-[#D69E25] text-[#021231] font-black text-xs hover:bg-amber-400 transition"
          >
            {paid ? (authed === false ? "Ouvrir FORTIA HUB" : "Accéder à mon achat") : "Retour au panier"}
          </Link>
          {/* Lien « Accueil » masqué quand la session n'est pas présente ici :
              on ne renvoie pas l'utilisateur vers une page qui lui dirait
              « connectez-vous » alors que son paiement est réussi. */}
          {authed !== false && (
            <Link
              href="/"
              className="px-4 py-3 rounded-xl border border-slate-700 text-slate-300 font-bold text-xs hover:border-slate-500 transition"
            >
              Accueil
            </Link>
          )}
        </div>

        {paid && authed === true && (
          <p className="text-[11px] text-slate-400">
            Redirection automatique vers votre achat dans {countdown} s…
          </p>
        )}
        {receiptNotice && <p className="text-[11px] text-amber-300">{receiptNotice}</p>}
      </section>
    </main>
  );
}

export default function PaymentReturnPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#021231] text-white flex items-center justify-center">
          <span className="w-6 h-6 border-2 border-[#D69E25] border-t-transparent rounded-full animate-spin" />
        </main>
      }
    >
      <ReturnContent />
    </Suspense>
  );
}

