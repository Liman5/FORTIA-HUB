"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useAuth, useMarketplace } from "@/lib/store/domains/contexts";
import { useActiveSection } from "@/lib/store/useActiveSection";
import { VendorDashboard } from "@/components/VendorDashboard";
import { ReviewsManagerPanel } from "@/components/reviews/ReviewsManagerPanel";
import { fetchUnreadSummary } from "@/lib/services/messagingClient";
import { Lock } from "lucide-react";

function getStoreSlug(store: { slug?: string; name?: string }): string {
  const base = store.slug && store.slug.trim() ? store.slug : (store.name || "boutique");
  return base.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "boutique";
}

export function VendorPage() {
  const { isUserLoggedIn, userProfile } = useAuth();
  const { stores, marketplaceProducts, marketplaceOrders, payoutRequests, addProduct, updateProduct, deleteProduct, updateStore, requestPayout, openStore } = useMarketplace();
  const [spaceTab, setSpaceTab] = React.useState<"dashboard" | "reviews">("dashboard");

  // Messages reçus en tant que vendeur (badge numéroté sur l'onglet).
  const [chatUnread, setChatUnread] = React.useState(0);
  React.useEffect(() => {
    if (!isUserLoggedIn) return;
    let mounted = true;
    const load = async () => {
      const summary = await fetchUnreadSummary();
      if (mounted) setChatUnread(summary.asVendor);
    };
    load();
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") load();
    }, 20000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [isUserLoggedIn]);

  const { setActiveTab } = useActiveSection();
  const router = useRouter();

  if (!isUserLoggedIn) {
    return (
      <div className="py-16 px-4 max-w-2xl mx-auto text-center space-y-6">
        <div className="p-8 sm:p-10 bg-[#011D46]/90 border-2 border-[#D69E25]/40 rounded-3xl space-y-5 shadow-2xl relative overflow-hidden">
          <div className="w-16 h-16 rounded-2xl bg-[#D69E25]/20 border border-[#D69E25]/40 text-[#D69E25] flex items-center justify-center mx-auto shadow-inner">
            <Lock className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-black text-white">
              Espace Vendeur Réservé aux Membres
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed font-medium max-w-lg mx-auto">
              Veuillez vous connecter à votre compte pour gérer votre boutique, publier vos
              e-books et suivre vos commandes.
            </p>
          </div>
          <button
            onClick={() => router.push("/login")}
            className="px-6 py-3 bg-[#D69E25] text-[#021231] font-black rounded-xl text-xs shadow-lg hover:bg-amber-400 transition cursor-pointer"
          >
            Se Connecter à Mon Compte
          </button>
        </div>
      </div>
    );
  }

  // === Boutique du vendeur CONNECTÉ uniquement =====
  // Sécurité : un compte ne peut gérer QUE sa propre boutique, et uniquement
  // si celle-ci a été approuvée (statut "active"). On ne retombe JAMAIS sur
  // activeVendorStore (boutique d'une autre personne consultée au préalable).
  const userEmail = (userProfile?.email || "").trim().toLowerCase();
  const myStore = userEmail
    ? stores.find(
        (s) => s.ownerEmail?.trim().toLowerCase() === userEmail && s.status === "active"
      ) || null
    : null;
  const myPendingStore = userEmail
    ? stores.find(
        (s) => s.ownerEmail?.trim().toLowerCase() === userEmail && s.status === "pending"
      ) || null
    : null;

  // L'utilisateur est connecté mais sa boutique est encore en attente d'approbation
  if (!myStore && myPendingStore) {
    return (
      <div className="py-16 px-4 max-w-2xl mx-auto text-center space-y-6">
        <div className="p-8 sm:p-10 bg-[#011D46]/90 border-2 border-[#D69E25]/40 rounded-3xl space-y-5 shadow-2xl">
          <div className="w-16 h-16 rounded-2xl bg-amber-500/20 border border-amber-500/40 text-amber-400 flex items-center justify-center mx-auto">
            <Lock className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-black text-white">Boutique en attente d&apos;approbation</h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed font-medium max-w-lg mx-auto">
              Votre demande de boutique est en cours de validation par l&apos;administration.
              Vous recevrez une notification dès que votre boutique sera approuvée et
              accessible depuis votre Espace Vendeur.
            </p>
          </div>
          <button
            onClick={() => setActiveTab("member")}
            className="px-6 py-3 bg-[#D69E25] text-[#021231] font-black rounded-xl text-xs shadow-lg hover:bg-amber-400 transition cursor-pointer"
          >
            Retour à mon Espace Membre
          </button>
        </div>
      </div>
    );
  }

  // Si l'utilisateur est connecté mais n'a PAS encore de boutique approuvée
  if (!myStore) {
    return (
      <div className="py-16 px-4 max-w-2xl mx-auto text-center space-y-6">
        <div className="p-8 sm:p-10 bg-[#011D46]/90 border-2 border-[#D69E25]/40 rounded-3xl space-y-5 shadow-2xl">
          <div className="w-16 h-16 rounded-2xl bg-[#D69E25]/20 border border-[#D69E25]/40 text-[#D69E25] flex items-center justify-center mx-auto">
            <Lock className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-black text-white">Aucune boutique approuvée</h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed font-medium max-w-lg mx-auto">
              Vous n'avez pas encore de boutique active sur FORTIA HUB. Soumettez une candidature vendeur depuis la
              page Marketplace, puis attendez l'approbation de l'administration. Une notification vous préviendra
              dès que votre boutique sera approuvée.
            </p>
          </div>
          <button
            onClick={() => setActiveTab("marketplace")}
            className="px-6 py-3 bg-[#D69E25] text-[#021231] font-black rounded-xl text-xs shadow-lg hover:bg-amber-400 transition cursor-pointer"
          >
            Devenir Vendeur
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["dashboard", "Ma boutique"],
              ["messages", "Messages des clients"],
              ["reviews", "Avis de mes produits"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                // Chat universel : page dédiée plein écran (/messages).
                if (key === "messages") {
                  router.push("/messages");
                  return;
                }
                setSpaceTab(key as "dashboard" | "reviews");
              }}
              className={`relative px-4 py-2.5 rounded-xl border text-[11px] font-black transition ${
                spaceTab === key
                  ? "bg-[#D69E25]/15 border-[#D69E25] text-[#D69E25]"
                  : "bg-[#011D46] border-slate-700 text-slate-300 hover:border-[#D69E25]/50"
              }`}
            >
              {label}
              {key === "messages" && chatUnread > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] text-center text-[9px] font-black bg-[#D69E25] text-[#021231] rounded-full px-1.5 py-0.5">
                  {chatUnread > 99 ? "99+" : chatUnread}
                </span>
              )}
            </button>
          ))}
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
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5">
          <ReviewsManagerPanel type="product" />
        </div>
      )}
    </div>
  );
}
