"use client";
import {Atelier} from "../Atelier";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronRight, Loader2, ShoppingBag, ShieldCheck, Trash2 } from "lucide-react";
import { useAppStore } from "@/lib/store/AppStore";
import { useAuth, useCommerce } from "@/lib/store/domains/contexts";
import { CheckoutStep } from "@/components/CheckoutStep";
import { ContentCover } from "@/components/discovery/ContentCover";
import type { CartItem } from "@/lib/types";
import { formatDisplayPrice } from "@/lib/data/currency";
import { useDisplayMoneyConfig } from "@/lib/store/useDisplayCurrency";
import styles from "@/components/checkout.module.css";


function cartItemKind(type: CartItem["type"]) {
  return type === "course" ? "Formation" : type === "service" ? "Prestation de service" : "Produit numérique";
}

const loginUrl = `/login?next=${encodeURIComponent("/cart?payer=1")}`;

export function CartPage() {
  const router = useRouter();
  const { platformLoaded, siteContent } = useAppStore();
  const money = useDisplayMoneyConfig(siteContent);
  const { rate } = money;
  const { isUserLoggedIn, userProfile, sessionChecking } = useAuth();
  const { cartItems, removeFromCart, clearCart, handlePaymentSuccess } = useCommerce();
  const [step, setStep] = useState<"cart" | "payment">("cart");
  const [paidItems, setPaidItems] = useState<CartItem[]>([]);
  const [completed, setCompleted] = useState<"payment" | "quote" | null>(null);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("payer") === "1") setStep("payment");
  }, []);

  const count = cartItems.length;
  const checkoutItems = paidItems.length > 0 ? paidItems : cartItems;
  const total = cartItems.reduce((sum, item) => sum + (Number(item.price) || 0), 0);
  const checkoutTotal = checkoutItems.reduce((sum, item) => sum + (Number(item.price) || 0), 0);
  const isQuote = completed === "quote" || (checkoutItems.length > 0 && checkoutItems.every((item) => item.type === "service"));
  const mixed = cartItems.some((item) => item.type === "service") && !isQuote;
  const multipleQuotes = isQuote && cartItems.length > 1;
  const current = completed ? 2 : step === "payment" ? 1 : 0;
  const steps = ["Panier", isQuote ? "Coordonnées" : "Paiement", isQuote ? "Demande" : "Accès"];

  function startPayment() {
    if (!count || mixed || multipleQuotes) return;
    if (!isUserLoggedIn) {
      router.push(loginUrl);
      return;
    }
    setPaidItems(cartItems);
    setStep("payment");
  }

  function backToCart() {
    setPaidItems([]);
    setStep("cart");
  }

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <Link className={styles.back} href="/marketplace"><ArrowLeft aria-hidden="true" /> Revenir à la boutique</Link>
        <header className={styles.header}>
          <div className={styles.headerCopy}>
            {completed&&<Atelier motif="success" width={92}/>}
            <h1>{completed ? (completed === "quote" ? "Votre demande" : "Votre commande") : step === "payment" ? (isQuote ? "Demande de devis" : "Finaliser ma commande") : "Mon panier"}</h1>
            <p>{completed ? "Retrouvez les détails ci-dessous." : step === "payment" ? "Vérifiez vos coordonnées avant de continuer." : "Vérifiez vos articles avant de continuer."}</p>
          </div>
          <ol className={styles.steps} aria-label="Étapes de commande">
            {steps.map((label, index) => (
              <li key={label} aria-current={index === current ? "step" : undefined} data-done={index < current || undefined}>
                {index > 0 && <ChevronRight className={styles.separator} aria-hidden="true" />}
                <span className={styles.stepNumber}>{index < current ? <Check aria-hidden="true" /> : index + 1}</span>
                {label}
              </li>
            ))}
          </ol>
        </header>

        {(!platformLoaded || (step === "payment" && sessionChecking)) ? (
          <section className={styles.centerCard} role="status">
            <Loader2 className={styles.spinner} aria-hidden="true" />
            <p>Chargement de votre panier…</p>
          </section>
        ) : step === "payment" && !isUserLoggedIn ? (
          <section className={styles.centerCard} aria-labelledby="checkout-login">
            <span className={styles.iconTile}><ShieldCheck aria-hidden="true" /></span>
            <h2 id="checkout-login">Connectez-vous pour continuer</h2>
            <p>Votre commande, vos accès et votre reçu seront rattachés à votre compte.</p>
            <div className={styles.actions}>
              <Link className={styles.primary} href={loginUrl}>Se connecter <ArrowRight aria-hidden="true" /></Link>
              <button className={styles.secondary} onClick={backToCart} type="button">Retour au panier</button>
            </div>
          </section>
        ) : step === "payment" && (checkoutItems.length > 0 || completed) ? (
          <CheckoutStep
            cartItems={checkoutItems}
            totalAmountUsd={checkoutTotal}
            displayRate={rate}
            onPaymentSuccess={(order) => {
              setPaidItems(checkoutItems);
              handlePaymentSuccess(order);
              setCompleted(order.status === "En attente API" ? "quote" : "payment");
            }}
            buyerUserId={userProfile?.id}
            defaultBuyer={{ name: userProfile?.name, email: userProfile?.email, phone: userProfile?.phone }}
            onBack={backToCart}
          />
        ) : count === 0 ? (
          <section className={styles.centerCard} aria-labelledby="empty-cart">
            <span className={styles.iconTile}><ShoppingBag aria-hidden="true" /></span>
            <h2 id="empty-cart">Votre panier est vide</h2>
            <p>Ajoutez une formation ou une ressource numérique pour la retrouver ici.</p>
            <div className={styles.actions}>
              <Link className={styles.primary} href="/marketplace">Explorer la boutique <ArrowRight aria-hidden="true" /></Link>
              <Link className={styles.secondary} href="/academy"><BookOpen aria-hidden="true" /> Voir les formations</Link>
            </div>
          </section>
        ) : (
          <div className={styles.columns}>
            <section className={styles.card} aria-labelledby="cart-items">
              <div className={styles.sectionHead}>
                <h2 id="cart-items">Vos articles <span className={styles.count}>{count}</span></h2>
                <button className={styles.remove} onClick={clearCart} type="button"><Trash2 aria-hidden="true" /> Vider le panier</button>
              </div>
              <ul className={styles.itemList}>
                {cartItems.map((item) => (
                  <li className={styles.item} key={item.id}>
                    <div className={styles.itemCover} aria-hidden="true">
                      <ContentCover src={item.image} label={item.categoryLabel || cartItemKind(item.type)} kind={item.type === "course" ? "course" : "product"} />
                    </div>
                    <div className={styles.itemInfo}>
                      <span className={styles.badge} data-type={item.type}>{cartItemKind(item.type)}</span>
                      <h3>{item.title}</h3>
                      {item.categoryLabel && item.categoryLabel !== cartItemKind(item.type) && <p>{item.categoryLabel}</p>}
                    </div>
                    <div className={styles.itemActions}>
                      <strong>{item.type === "service" ? "Sur devis" : formatDisplayPrice(item.price, money)}</strong>
                      <button className={styles.remove} onClick={() => removeFromCart(item.id)} type="button" aria-label={`Retirer ${item.title}`}>
                        <Trash2 aria-hidden="true" /> <span>Retirer</span>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
            <aside className={styles.summary} aria-labelledby="cart-summary">
              <div className={styles.card}>
                <h2 id="cart-summary">Récapitulatif</h2>
                <dl className={styles.detailList}>
                  <div><dt>Articles</dt><dd>{count}</dd></div>
                  <div className={styles.total}><dt>{isQuote ? "Tarif" : "Total estimé"}</dt><dd>{isQuote ? "Sur devis" : formatDisplayPrice(total, money)}</dd></div>
                </dl>
                {mixed || multipleQuotes ? <p className={styles.warning}>{mixed ? "Les prestations de service sont à commander séparément des formations et produits numériques." : "Faites une demande distincte pour chaque prestation."}</p> : (
                  <p className={styles.caption}>{isQuote ? "Aucun montant n’est débité lors de la demande." : "Le montant définitif est calculé avant le paiement."}</p>
                )}
                <button className={styles.primary} onClick={startPayment} type="button" disabled={mixed || multipleQuotes}>
                  {isQuote ? "Demander un devis" : "Passer au paiement"} <ArrowRight aria-hidden="true" />
                </button>
                {!isQuote && <p className={styles.security}><ShieldCheck aria-hidden="true" /> Accès après confirmation du paiement</p>}
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
