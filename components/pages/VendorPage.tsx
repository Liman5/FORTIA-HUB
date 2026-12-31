"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock3, Loader2, Lock, MessageCircle, Star, Store } from "lucide-react";
import { useAuth, useMarketplace, useUi } from "@/lib/store/domains/contexts";
import { useAppStore } from "@/lib/store/AppStore";
import { useActiveSection } from "@/lib/store/useActiveSection";
import { VendorDashboard } from "@/components/VendorDashboard";
import { ReviewsManagerPanel } from "@/components/reviews/ReviewsManagerPanel";
import { fetchUnreadSummary } from "@/lib/services/messagingClient";
import { storeHref } from "@/lib/data/storeSlug";
import { professionalOwnsStore } from "@/lib/data/professional";
import styles from "@/components/vendor-workspace.module.css";

const subscribeToHydration = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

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
        <span className={styles.kicker}>Fortia Hub · Produits numériques</span>
        <h1>{title}</h1>
        <p>{children}</p>
        <button type="button" className={styles.primary} onClick={onAction}>{label}</button>
      </section>
    </div>
  );
}

export function VendorPage({productNet,section="products",available=0,storeId,embedded=false}:{productNet?:Record<string,number>;section?:string;available?:number;storeId?:string;embedded?:boolean}={}) {
  const { isUserLoggedIn, userProfile } = useAuth();
  const {setKycModalOpen,setVendorApplicationModalOpen}=useUi();
  const { platformLoaded } = useAppStore();
  const { stores, marketplaceProducts, marketplaceOrders, payoutRequests, addProduct, updateProduct, deleteProduct, updateStore, requestPayout } = useMarketplace();
  const [spaceTab, setSpaceTab] = React.useState<"dashboard" | "reviews">("dashboard");
  const hydrated = React.useSyncExternalStore(subscribeToHydration, getClientSnapshot, getServerSnapshot);
  const [chatUnread, setChatUnread] = React.useState(0);

  // Messages reçus dans le rôle vendeur : garder le badge et le lien vers /messages.
  React.useEffect(() => {
    if (!isUserLoggedIn || embedded) return;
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
  }, [isUserLoggedIn, embedded]);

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
  const identity={id:userProfile?.id||"",email:userProfile?.email||""};
  const myStore = stores.find((s) => (!storeId || s.id === storeId) && professionalOwnsStore(s,identity) && s.status === "active") || null;
  const myPendingStore = stores.find((s) => (!storeId||s.id===storeId)&&professionalOwnsStore(s,identity) && s.status === "pending") || null;

  if(!myStore&&stores.some(s=>(!storeId||s.id===storeId)&&professionalOwnsStore(s,identity)&&s.status==="suspended"))return <VendorGate title="Boutique suspendue" label="Contacter l’assistance" onAction={()=>router.push("/assistance")}>La suspension ne peut pas être levée par une nouvelle demande d’ouverture.</VendorGate>;
  if (!myStore && myPendingStore && myPendingStore.vendorId!==identity.id) return <VendorGate title="Boutique historique à rattacher" label="Contacter l’assistance" onAction={()=>router.push("/assistance")}>Cette boutique doit être rattachée à votre compte par l’assistance avant de pouvoir l’ouvrir.</VendorGate>;
  if (!myStore && myPendingStore && userProfile.kycStatus==="approuve") {
    return <VendorGate pending title="Reprendre ma boutique" label="Confirmer l’ouverture" onAction={()=>setVendorApplicationModalOpen(true)}>Votre identité professionnelle est vérifiée. Confirmez les informations de cette boutique historique, sans nouvelle validation.</VendorGate>;
  }

  if (!myStore&&userProfile.kycStatus!=="approuve")return <VendorGate title="Vérification professionnelle requise" label="Vérifier mon identité" onAction={()=>setKycModalOpen(true)}>Une seule vérification pour les produits numériques, les formations et les prestations.</VendorGate>;
  if (!myStore) {
    return (
      <VendorGate title="Ouvrir ma boutique" label="Créer ma boutique" onAction={() => setVendorApplicationModalOpen(true)}>
        Votre identité professionnelle est approuvée. Renseignez les informations de votre boutique pour l’ouvrir directement.
      </VendorGate>
    );
  }

  return (
    <div className={`${styles.page} ${embedded ? styles.embedded : ""}`}>
      {!embedded && <div className={styles.container}>
        <div className={styles.spaceBar}>
          <span className={styles.kicker}>Fortia Hub · Produits numériques</span>
          <nav className={styles.topTabs} aria-label="Produits numériques">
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
      </div>}

      {embedded || spaceTab === "dashboard" ? (
        <VendorDashboard productNet={productNet} key={section + myStore.id} embedded={embedded} section={section} available={available}
          store={myStore}
          products={marketplaceProducts.filter(
            (p) => p.storeId === myStore.id
          )}
          orders={marketplaceOrders.filter(
            (o) => o.storeId === myStore.id
          )}
          payoutRequests={payoutRequests.filter(
            (p) => p.storeId === myStore.id
          )}
          onAddProduct={addProduct}
          onUpdateProduct={updateProduct}
          onDeleteProduct={deleteProduct}
          onUpdateStore={updateStore}
          onRequestPayout={requestPayout}
          onViewPublicStore={() => {
            router.push(storeHref(myStore));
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
