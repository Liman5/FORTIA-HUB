"use client";
import {PurchaseSuccess} from "@/components/PurchaseSuccess";

// ============================================================
// FORTIA HUB — ÉTAPE « PAIEMENT » (composant de PAGE, réutilisable)
// ------------------------------------------------------------
// Issu de l'ancienne fenêtre `PaymentGatewayModal` : le code de paiement n'est
// plus superposé, il vit DANS la page panier (étape 2). Le composant est
// autonome : il suffit de le rendre avec les articles et un `onPaymentSuccess`
// pour l'utiliser ailleurs (ex. une future route /checkout).
// ============================================================

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Clock3, Download, Loader2, Lock, ShieldCheck, Smartphone } from "lucide-react";
import type { CartItem, MarketplaceOrder } from "@/lib/types";
import { apiWritePlatform } from "@/lib/services/platformWrite";
import { createCheckout, fetchPaymentProviders } from "@/lib/services/paymentsClient";
import { downloadOrderReceipt } from "@/lib/services/receiptsClient";
import { formatDisplayPrice, formatGatewayAmount } from "@/lib/data/currency";
import { useDisplayCurrency } from "@/lib/store/useDisplayCurrency";
import styles from "@/components/checkout.module.css";

export interface CheckoutStepProps {
  cartItems: CartItem[];
  totalAmountUsd: number;
  displayRate: number;
  /** Appelé après paiement confirmé OU demande de devis enregistrée. */
  onPaymentSuccess: (order: MarketplaceOrder) => void;
  /** ID du membre connecté (liaison commande → compte membre). */
  buyerUserId?: string;
  /** Coordonnées connues du membre connecté (pré-remplissage). */
  defaultBuyer?: { name?: string; email?: string; phone?: string };
  /** Retour à l'étape précédente (récapitulatif du panier). */
  onBack?: () => void;
}

export const CheckoutStep: React.FC<CheckoutStepProps> = ({
  cartItems,
  totalAmountUsd,
  displayRate,
  onPaymentSuccess,
  buyerUserId,
  defaultBuyer,
  onBack,
}) => {
  const [errorNotice, setErrorNotice] = useState("");
  const [buyerLastName, setBuyerLastName] = useState("");
  const [buyerFirstName, setBuyerFirstName] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [saveBuyerInfo, setSaveBuyerInfo] = useState(false);
  const [receiptNotice, setReceiptNotice] = useState("");
  const [supportNote, setSupportNote] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [paymentComplete, setPaymentComplete] = useState(false);
  const [currentOrder, setCurrentOrder] = useState<MarketplaceOrder | null>(null);
  /** Paiement créé mais NON confirmé : aucun accès n'est accordé. */
  const [pendingOrder, setPendingOrder] = useState<{
    orderId: string;
    orderNumber: string;
    totalMinor: number;
    currency: string;
    returnToken?: string;
  } | null>(null);
  /** Moyens de paiement réellement configurés côté serveur. */
  const [availableProviders, setAvailableProviders] = useState<string[]>([]);
  const [internalSandbox,setInternalSandbox]=useState(false);
  const [providerLoading, setProviderLoading] = useState(true);
  const [settledAmount, setSettledAmount] = useState<{ currency?: string; totalMinor: number } | null>(null);

  const { currency } = useDisplayCurrency();
  const estimate = formatDisplayPrice(totalAmountUsd, { rate: displayRate, showSecondaryUsd: false, displayCurrency: currency });

  // Moyens de paiement réellement configurés côté serveur (aucune simulation).
  useEffect(() => {
    let cancelled = false;
    fetchPaymentProviders()
      .then(({ available,internalSandbox }) => {
        if (cancelled) return;
        setAvailableProviders(available);
        setInternalSandbox(internalSandbox===true);
        setProviderLoading(false);
      })
      .catch(() => {
        if (!cancelled) setProviderLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Pré-remplissage avec les informations du compte (modifiables).
  useEffect(() => {
    if (!defaultBuyer) return;
    const parts = String(defaultBuyer.name || "").trim().split(/\s+/);
    setBuyerFirstName((current) => current || parts[0] || "");
    setBuyerLastName((current) => current || parts.slice(1).join(" ") || "");
    setBuyerEmail((current) => current || defaultBuyer.email || "");
    setBuyerPhone((current) => current || defaultBuyer.phone || "");
  }, [defaultBuyer]);

  /** Le panier ne contient-il QUE des services ? (commande de service) */
  const isServiceOrder = cartItems.length > 0 && cartItems.every((item) => item.type === "service");

  const handleProcessPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isProcessing || !cartItems.length) return;
    setErrorNotice("");
    if ((!buyerLastName && !buyerFirstName) || !buyerEmail || !buyerPhone) {
      setErrorNotice("Renseignez votre nom, prénom, adresse e-mail et numéro de téléphone.");
      return;
    }
    const fullBuyerName = `${buyerFirstName} ${buyerLastName}`.trim() || "Client FORTIA";

    if (cartItems.some((item) => item.type === "service") && (!isServiceOrder || cartItems.length > 1)) {
      setErrorNotice("Faites une demande par prestation, séparément de vos achats numériques.");
      return;
    }

    setIsProcessing(true);
    try {
      // Mémorisation FACULTATIVE des coordonnées pour les prochains achats.
      // Uniquement si le membre l'a demandé explicitement (case cochée).
      if (saveBuyerInfo && buyerUserId) {
        void apiWritePlatform("update-profile", {
          name: fullBuyerName,
          phone: buyerPhone.trim(),
        }).catch(() => null);
      }

      // ---- Prestations de service : demande de devis (aucun paiement) ----
      if (isServiceOrder) {
        const result = await apiWritePlatform("order-service", {
          serviceId: cartItems[0]?.id,
          clientName: fullBuyerName,
          clientEmail: buyerEmail,
          clientPhone: buyerPhone,
          notes: supportNote.trim(),
        });
        if (!result.success) {
          throw new Error(result.error || "La demande de service n'a pas pu être enregistrée.");
        }
        const quoteOrder: MarketplaceOrder = {
          id: `svc-${Date.now()}`,
          orderNumber: `SRV-${Date.now().toString(36).toUpperCase()}`,
          buyerName: fullBuyerName,
          buyerEmail,
          buyerPhone,
          storeName: "Services FORTIA HUB",
          productTitle: cartItems[0]?.title || "Prestation de service",
          amountUsd: totalAmountUsd,
          platformCommissionUsd: 0,
          vendorEarningsUsd: 0,
          paymentGateway: "Wave API",
          transactionRef: "",
          status: "En attente API",
          createdAt: new Date().toISOString().split("T")[0],
        } as unknown as MarketplaceOrder;
        setCurrentOrder(quoteOrder);
        setPaymentComplete(true);
        onPaymentSuccess(quoteOrder);
        return;
      }

      // ---- Formations / produits numériques : paiement 100 % serveur ----
      const provider=internalSandbox&&availableProviders.includes("sandbox")?"sandbox":availableProviders.includes("saspay")?"saspay":null;
      if (!provider) {
        throw new Error("Aucun moyen de paiement disponible. Contactez l'administration.");
      }

      const items = cartItems
        .filter((item) => item.type === "course" || item.type === "product")
        .map((item) => ({ type: item.type, id: item.id, quantity: 1 }));

      if (items.length === 0) {
        throw new Error("Aucun article payable dans le panier.");
      }

      const result = await createCheckout({
        items,
        provider,
        buyer: { name: fullBuyerName, email: buyerEmail, phone: buyerPhone },
      });
      if (!result.success) {
        throw new Error(result.error || "Le paiement n'a pas pu être initialisé.");
      }

      if (result.status === "paid") {
        const order: MarketplaceOrder = {
          id: String(result.orderId || ""),
          orderNumber: String(result.orderNumber || ""),
          buyerName: fullBuyerName,
          buyerEmail,
          buyerPhone,
          buyerUserId,
          storeName: "FORTIA HUB",
          productTitle: cartItems[0]?.title || "Commande",
          amountUsd: String(result.currency).toUpperCase() === "USD" ? Number(result.totalMinor || 0) / 100 : 0,
          currency: result.currency,
          totalMinor: Number(result.totalMinor || 0),
          platformCommissionUsd: 0,
          vendorEarningsUsd: 0,
          paymentGateway: result.provider || "FORTIA",
          transactionRef: "",
          status: "Payé",
          createdAt: new Date().toISOString().split("T")[0],
        } as unknown as MarketplaceOrder;
        setSettledAmount({ totalMinor: Number(result.totalMinor || 0), currency: result.currency });
        setCurrentOrder(order);
        setPaymentComplete(true);
        onPaymentSuccess(order);
        return;
      }

      if (result.requiresRedirect && result.checkoutUrl) {
        window.location.href = String(result.checkoutUrl);
        return;
      }

      // Paiement en attente : AUCUN accès tant que le webhook n'a pas confirmé.
      setPendingOrder({
        orderId: String(result.orderId || ""),
        orderNumber: String(result.orderNumber || ""),
        totalMinor: Number(result.totalMinor || 0),
        currency: String(result.currency || ""),
        returnToken: result.returnToken ? String(result.returnToken) : undefined,
      });
    } catch (error) {
      setErrorNotice(error instanceof Error ? error.message : "Le paiement n’a pas pu être initialisé. Réessayez.");
    } finally {
      setIsProcessing(false);
    }
  };

  if (paymentComplete && currentOrder) {
    const isQuote = currentOrder.status === "En attente API";
    const testPaid=String(currentOrder.paymentGateway)==="sandbox";

    return (
      <section className={styles.centerCard} aria-labelledby="checkout-done">
        <PurchaseSuccess/>
        <h2 id="checkout-done">{isQuote ? "Demande de devis enregistrée" : testPaid?"Achat de test confirmé !":"Achat réussi !"}</h2>
        <p>{isQuote ? "Votre demande a été transmise à Fortia Hub. Aucun paiement n’a été effectué." : testPaid?"La commande de test est confirmée. Aucun argent réel n’a été débité. Retrouvez vos accès dans votre bibliothèque.":"Votre paiement a été confirmé. Vos accès sont disponibles dans votre bibliothèque."}</p>
        <dl className={styles.resultDetails}>
          <div><dt>Référence</dt><dd>{currentOrder.orderNumber}</dd></div>
          {!isQuote && settledAmount && <div><dt>{testPaid?"Montant simulé":"Montant réglé"}</dt><dd>{formatGatewayAmount(settledAmount.totalMinor, settledAmount.currency)}</dd></div>}
        </dl>
        {!isQuote&&<>{cartItems.map(i=><div key={i.id} className="flex items-center gap-3 text-left">{i.image&&<img src={i.image} alt="" className="w-20 h-16 rounded-xl object-cover"/>}<strong>{i.title}</strong></div>)}<p>Les articles achetés sont retirés du panier à la synchronisation.</p></>}
        {!isQuote && (
          <div className={styles.actions}>
            {cartItems.filter(i=>i.type==="course").map(i=><Link className={styles.primary} key={i.id} href={"/course/"+encodeURIComponent(i.id)+"/learn"}>Commencer la formation · {i.title}</Link>)}
            <Link className={styles.primary} href="/library">Ouvrir ma bibliothèque <ArrowRight aria-hidden="true" /></Link>
            {currentOrder.status === "Payé" && currentOrder.id && (
              <button type="button" className={styles.secondary} onClick={async () => {
                const result = await downloadOrderReceipt(currentOrder.id as string);
                setReceiptNotice(result.ok ? "" : result.error || "Reçu indisponible.");
              }}><Download aria-hidden="true" /> Télécharger le reçu</button>
            )}
          </div>
        )}
        {receiptNotice && <p role="status">{receiptNotice}</p>}
      </section>
    );
  }

  if (pendingOrder) {
    const orderHref = `/payments/return?order_id=${encodeURIComponent(pendingOrder.orderId)}${pendingOrder.returnToken ? `&token=${encodeURIComponent(pendingOrder.returnToken)}` : ""}`;
    return (
      <section className={styles.centerCard} aria-labelledby="checkout-pending">
        <span className={styles.iconTile}><Clock3 aria-hidden="true" /></span>
        <h2 id="checkout-pending">Paiement en attente</h2>
        <p>Votre commande est enregistrée. Vos accès seront disponibles quand le fournisseur confirmera le paiement.</p>
        <dl className={styles.resultDetails}>
          <div><dt>Référence</dt><dd>{pendingOrder.orderNumber}</dd></div>
          <div><dt>Montant</dt><dd>{formatGatewayAmount(pendingOrder.totalMinor, pendingOrder.currency)}</dd></div>
        </dl>
        <div className={styles.actions}>
          <Link className={styles.primary} href={orderHref}>Suivre le paiement <ArrowRight aria-hidden="true" /></Link>
          {onBack && <button type="button" className={styles.secondary} onClick={onBack}>Retour au panier</button>}
        </div>
      </section>
    );
  }

  const unsupportedCart = cartItems.some((item) => item.type === "service") && (!isServiceOrder || cartItems.length > 1);
  const paymentAvailable = internalSandbox&&availableProviders.includes("sandbox")||availableProviders.includes("saspay");

  return (
    <>
      {onBack && <button className={styles.back} type="button" onClick={onBack}><ArrowLeft aria-hidden="true" /> Retour au panier</button>}
      <form onSubmit={handleProcessPayment} className={styles.columns} aria-label={isServiceOrder ? "Demande de devis" : "Paiement sécurisé"} aria-busy={isProcessing}>
        <section className={styles.card} aria-labelledby="checkout-contact">
          <h2 id="checkout-contact">Vos coordonnées</h2>
          <p className={styles.caption}>Utilisées pour le suivi de votre {isServiceOrder ? "demande" : "commande"}.</p>
          <div className={styles.fieldGrid}>
            <label>Prénom <span aria-hidden="true">*</span>
              <input type="text" autoComplete="given-name" required value={buyerFirstName} onChange={(e) => setBuyerFirstName(e.target.value)} />
            </label>
            <label>Nom <span aria-hidden="true">*</span>
              <input type="text" autoComplete="family-name" required value={buyerLastName} onChange={(e) => setBuyerLastName(e.target.value)} />
            </label>
            <label>Adresse e-mail <span aria-hidden="true">*</span>
              <input type="email" autoComplete="email" required value={buyerEmail} onChange={(e) => setBuyerEmail(e.target.value)} />
            </label>
            <label>Téléphone / WhatsApp <span aria-hidden="true">*</span>
              <input type="tel" autoComplete="tel" required value={buyerPhone} onChange={(e) => setBuyerPhone(e.target.value)} placeholder="+228 …" />
            </label>
          </div>
          {buyerUserId && (
            <label className={styles.remember}>
              <input type="checkbox" checked={saveBuyerInfo} onChange={(e) => setSaveBuyerInfo(e.target.checked)} />
              Enregistrer mes coordonnées pour mes prochains paiements
            </label>
          )}
          <details className={styles.optionalField}>
            <summary>Ajouter une note <span>Facultatif</span></summary>
            <label>Note pour Fortia Hub
              <input type="text" value={supportNote} onChange={(e) => setSupportNote(e.target.value)} />
            </label>
          </details>
        </section>
        <aside className={styles.summary} aria-labelledby="checkout-summary">
          <div className={styles.card}>
            <h2 id="checkout-summary">Récapitulatif</h2>
            <dl className={styles.detailList}>
              <div><dt>Articles</dt><dd>{cartItems.length}</dd></div>
              <div className={styles.total}><dt>{isServiceOrder ? "Tarif" : "Total estimé"}</dt><dd>{isServiceOrder ? "Sur devis" : `${estimate}`}</dd></div>
            </dl>
            {isServiceOrder ? (
              <p className={styles.caption}>Aucun montant ne sera débité lors de la demande.</p>
            ) : (
              <>
                <p className={styles.caption}>Le montant définitif est calculé avant le paiement.</p>
                {providerLoading ? <p className={styles.caption} role="status">Vérification des moyens de paiement…</p> : paymentAvailable ? (
                  <div className={styles.method}>
                    <span className={styles.methodIcon}><Smartphone aria-hidden="true" /></span>
                    <div><strong>{internalSandbox?"Paiement de test":"Mobile Money ou carte"}</strong><span>{internalSandbox?"Compte interne autorisé · aucun débit réel":"Choix du moyen de paiement sur SasPay"}</span></div>
                  </div>
                ) : (
                  <p className={styles.warning} role="status">Paiement en ligne momentanément indisponible. Réessayez plus tard.</p>
                )}
              </>
            )}
            {unsupportedCart && <p className={styles.warning}>Faites une demande par prestation, séparément de vos achats numériques.</p>}
            {errorNotice && <p className={styles.warning} role="alert">{errorNotice}</p>}
            <button className={styles.primary} type="submit" disabled={isProcessing || !cartItems.length || unsupportedCart || (!isServiceOrder && !paymentAvailable)}>
              {isProcessing ? <><Loader2 className={styles.spinner} aria-hidden="true" /> En cours…</> : isServiceOrder ? <>Envoyer la demande <ArrowRight aria-hidden="true" /></> : <>{internalSandbox?"Confirmer le paiement de test":"Continuer vers SasPay"} <Lock aria-hidden="true" /></>}
            </button>
            {!isServiceOrder && paymentAvailable && <p className={styles.security}><ShieldCheck aria-hidden="true" /> Accès après confirmation du paiement</p>}
          </div>
        </aside>
      </form>
    </>
  );
};
