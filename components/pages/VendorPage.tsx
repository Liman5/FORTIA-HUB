"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock3, Loader2, Lock, MessageCircle, Star, Store } from "lucide-react";
import { useAuth, useMarketplace } from "@/lib/store/domains/contexts";
import { useAppStore } from "@/lib/store/AppStore";
import { useActiveSection } from "@/lib/store/useActiveSection";
import { VendorDashboard } from "@/components/VendorDashboard";
import { ReviewsManagerPanel } from "@/components/reviews/ReviewsManagerPanel";
import { fetchUnreadSummary } from "@/lib/services/messagingClient";
import styles from "@/components/vendor-workspace.module.css";

const subscribeToHydration = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

function getStoreSlug(store: { slug?: string; name?: string }): string {
  const base = store.slug && store.slug.trim() ? store.slug : (store.name || "boutique");
  return base.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "boutique";
}

function VendorGate({
  title,
  children,
  label,
  onAction,
  pending = false,
}: {
  title: string;
  children: React.ReactNode;
  label: string;
  onAction: () => void;
  pending?: boolean;
}) {
  return (
    <div className={`${styles.page} ${styles.gate}`}>
      <section className={styles.gateCard}>
        <span className={styles.gateIcon} aria-hidden="true">{pending ? <Clock3 size={19} /> : <Lock size={19} />}</span>
        <span className={styles.kicker}>Fortia Hub · Espace vendeur</span>
        <h1>{title}</h1>
        <p>{children}</p>
        <button type="button" className={styles.primary} onClick={onAction}>{label}</button>
      </section>
    </div>
  );
}

export function VendorPage() {
  const { isUserLoggedIn, userProfile } = useAuth();
  const { platformLoaded } = useAppStore();
  const { stores, marketplaceProducts, marketplaceOrders, payoutRequests, addProduct, updateProduct, deleteProduct, updateStore, requestPayout } = useMarketplace();
  const [spaceTab, setSpaceTab] = React.useState<"dashboard" | "reviews">("dashboard");
  const hydrated = React.useSyncExternalStore(subscribeToHydration, getClientSnapshot, getServerSnapshot);
  const [chatUnread, setChatUnread] = React.useState(0);

  // Messages reçus dans le rôle vendeur : garder le badge et le lien vers /messages.
  React.useEffect(() => {
    if (!isUserLoggedIn) return;
    let mounted = true;
    const load = async () => {
      try {
        const summary = await fetchUnreadSummary();
        if (mounted) setChatUnread(summary.asVendor);
      } catch {
        // L'accès à la messagerie reste possible en cas de panne du compteur.
      }
    };
    void load();
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") void load();
    }, 20000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [isUserLoggedIn]);

  const { setActiveTab } = useActiveSection();
  const router = useRouter();

  if (!hydrated || (isUserLoggedIn && !platformLoaded)) {
    return (
      <div className={`${styles.page} grid place-items-center px-4`} role="status">
        <div className="text-center">
          <Loader2 size={24} className="mx-auto animate-spin motion-reduce:animate-none" aria-hidden="true" />
          <p className="ibx-small mt-2">Chargement de l’espace vendeur…</p>
        </div>
      </div>
    );
  }

  if (!isUserLoggedIn) {
    return (
      <VendorGate title="Accéder à votre espace vendeur" label="Se connecter" onAction={() => router.push("/login")}>
        Connectez-vous pour gérer votre boutique, publier vos produits numériques et suivre vos commandes.
      </VendorGate>
    );
  }

  // L'espace propriétaire ne retombe jamais sur une boutique consultée.
  const userEmail = (userProfile?.email || "").trim().toLowerCase();
  const myStore = userEmail
    ? stores.find((s) => s.ownerEmail?.trim().toLowerCase() === userEmail && s.status === "active") || null
    : null;
  const myPendingStore = userEmail
    ? stores.find((s) => s.ownerEmail?.trim().toLowerCase() === userEmail && s.status === "pending") || null
    : null;

  if (!myStore && myPendingStore) {
    return (
      <VendorGate pending title="Boutique en attente d’approbation" label="Retour à mon espace membre" onAction={() => setActiveTab("member")}>
        L’administration examine votre demande. Vous recevrez une notification quand votre boutique pourra être gérée ici.
      </VendorGate>
    );
  }

  if (!myStore) {
    return (
      <VendorGate title="Aucune boutique approuvée" label="Devenir vendeur" onAction={() => setActiveTab("marketplace")}>
        Soumettez votre candidature depuis la marketplace. Cet espace sera disponible après l’approbation de votre boutique.
      </VendorGate>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <div className={styles.spaceBar}>
          <span className={styles.kicker}>Fortia Hub · Espace vendeur</span>
          <nav className={styles.topTabs} aria-label="Espace vendeur">
            <button type="button" aria-pressed={spaceTab === "dashboard"} onClick={() => setSpaceTab("dashboard")}>
              <Store size={14} aria-hidden="true" /> Ma boutique
            </button>
            <Link href="/messages">
              <MessageCircle size={14} aria-hidden="true" /> Messages des clients
              {chatUnread > 0 && <span className={styles.unread} aria-label={`${chatUnread} non lu${chatUnread > 1 ? "s" : ""}`}>{chatUnread > 99 ? "99+" : chatUnread}</span>}
            </Link>
            <button type="button" aria-pressed={spaceTab === "reviews"} onClick={() => setSpaceTab("reviews")}>
              <Star size={14} aria-hidden="true" /> Avis de mes produits
            </button>
          </nav>
        </div>
      </div>

      {spaceTab === "dashboard" ? (
        <VendorDashboard
          store={myStore}
          products={marketplaceProducts.filter(
            (p) => p.storeId === myStore.id || p.storeName === myStore.name
          )}
          orders={marketplaceOrders.filter(
            (o) => o.storeId === myStore.id || o.storeName === myStore.name
          )}
          payoutRequests={payoutRequests.filter(
            (p) => p.storeId === myStore.id || p.storeName === myStore.name
          )}
          onAddProduct={addProduct}
          onUpdateProduct={updateProduct}
          onDeleteProduct={deleteProduct}
          onUpdateStore={updateStore}
          onRequestPayout={requestPayout}
          onViewPublicStore={() => {
            router.push(`/vendorstore/${encodeURIComponent(getStoreSlug(myStore))}`);
          }}
        />
      ) : (
        <div className={`${styles.container} py-3`}>
          <ReviewsManagerPanel type="product" />
        </div>
      )}
    </div>
  );
}
