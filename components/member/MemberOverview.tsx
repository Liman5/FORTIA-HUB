"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, Bell, LifeBuoy, Receipt, Settings, ShieldCheck, Tag } from "lucide-react";
import { useAppStore } from "@/lib/store/AppStore";
import { useFavorites } from "@/lib/store/favoritesStore";
import { formatDisplayPrice } from "@/lib/data/currency";
import { useDisplayMoneyConfig } from "@/lib/store/useDisplayCurrency";
import { NON_DIGITAL_TYPES } from "@/lib/data/productCategories";
import type { MarketplaceOrder, MarketplaceProduct, TrainingCenter, UserProfile, VendorStore } from "@/lib/types";
import { ContentCover } from "@/components/discovery/ContentCover";
import { Atelier } from "../Atelier";
import { ProfileHeader } from "./ProfileHeader";
import styles from "./MemberExperience.module.css";

type Props = {
  user: UserProfile;
  kycStatus: UserProfile["kycStatus"];
  badgeType?: UserProfile["badge"];
  orders: MarketplaceOrder[];
  products: MarketplaceProduct[];
  stores: VendorStore[];
  ownedStore?: VendorStore;
  instructorStatus?: TrainingCenter["status"];
  providerTypeLabel?: "freelance" | "entreprise";
  providerEligible: boolean;
  freelanceEligible: boolean;
  providerHasProfile?: boolean;
  isAdmin: boolean;
  providerProfileManager?: ReactNode;
  openKyc: () => void;
  openVendor: () => void;
  openInstructor: () => void;
};

const links = [
 {icon:Receipt,label:"Reçus et paiements",href:"/library?onglet=receipts"},
 {icon:Bell,label:"Notifications",href:"/notifications"},
 {icon:Settings,label:"Paramètres et sécurité",href:"/settings"},
 {icon:LifeBuoy,label:"Assistance",href:"mailto:support@fortiahub.com"}
] as const;

export function MemberOverview({ user, kycStatus, badgeType, orders, products, stores, ownedStore, instructorStatus, providerTypeLabel, providerEligible, freelanceEligible, providerHasProfile, isAdmin, providerProfileManager, openKyc, openVendor, openInstructor }: Props) {
  const [providerOpen, setProviderOpen] = useState(false);
  const { count: favorites } = useFavorites();
  const { siteContent } = useAppStore();
  const money = useDisplayMoneyConfig(siteContent);
  const bought = new Set((user.purchasedProductIds ?? []).filter(Boolean));
  for (const order of orders) {
    const ownsOrder = order.buyerUserId && user.id ? order.buyerUserId === user.id
      : !!user.email && order.buyerEmail?.toLowerCase() === user.email.toLowerCase();
    if (ownsOrder && order.status === "Payé" && order.productId && (!order.saleScope || order.saleScope === "digital_product")) bought.add(order.productId);
  }
  const openStores = new Set(stores.filter(store => store.status === "active" && store.isOpen !== false).map(store => store.id));
  const offer = products.find(product => {
    const current = Number(product.price);
    const previous = Number(product.originalPrice);
    return product.isPublished === true && product.isApproved === true && openStores.has(product.storeId)
      && !NON_DIGITAL_TYPES.includes(String(product.type)) && !bought.has(product.id)
      && !!product.title?.trim() && Number.isFinite(current) && Number.isFinite(previous)
      && current > 0 && previous > current && formatDisplayPrice(current, money) !== formatDisplayPrice(previous, money);
  });


  const verificationAction = kycStatus === "en_attente" ? "Suivre ma vérification"
    : kycStatus === "rejete" ? "Corriger mon dossier" : "Vérifier mon identité";
  const sellerActive = ownedStore?.status === "active";
  const sellerWaiting = ownedStore?.status === "pending";
  const sellerSuspended = ownedStore?.status === "suspended";
  const instructorSuspended = instructorStatus === "suspended" || instructorStatus === "banned";
  const instructorActive = instructorStatus === "active";
  const instructorWaiting = instructorStatus === "pending";
  const canEditProvider = providerTypeLabel === "entreprise" && providerEligible && !!providerProfileManager;
  const freelanceHref = "/freelances/espace";

  return <section className={styles.scope}>
    <div className={styles.wrap+" "+styles.compact}>
      <ProfileHeader user={user} kycStatus={kycStatus} badgeType={badgeType} onOpenKyc={openKyc}
        stats={{ courses: new Set((user.enrolledCourseIds ?? []).filter(Boolean)).size, favorites, purchases: bought.size, certificates: user.earnedCertificates?.length ?? 0 }} />

      <nav className={styles.hub} aria-label="Mes contenus">
        <Link href="/library"><Atelier motif="library" width={68}/>Bibliothèque</Link>
        <Link href="/library?onglet=courses&mode=offline"><Atelier motif="offline" width={68}/>Hors connexion</Link>
      </nav>
      <section className={styles.work}>
        <h2>{sellerActive || sellerSuspended || instructorActive || instructorSuspended || providerHasProfile ? "Mes activités" : "Devenir professionnel"}</h2>
        <Link href="/professional"><Atelier motif="shop" width={72}/><span><strong>{ownedStore || instructorStatus ? "Espace professionnel":"Vendre ou enseigner"}</strong><small>{sellerSuspended?"Boutique suspendue":instructorSuspended?"Centre suspendu":sellerWaiting||instructorWaiting?"Demande en cours":"Produits et formations"}</small></span><ArrowRight size={17}/></Link>
        {(sellerActive||sellerSuspended||instructorActive||instructorSuspended)&&<Link href="/professional/wallet"><Atelier motif="wallet" width={72}/><strong>Portefeuille</strong><ArrowRight size={17}/></Link>}
        {providerTypeLabel !== "entreprise" && (freelanceEligible || providerHasProfile) ?
          <Link href={freelanceHref}><Atelier motif="freelance" width={72}/><strong>Espace freelance</strong><ArrowRight size={17}/></Link> :
          <button type="button" aria-expanded={canEditProvider ? providerOpen : undefined} onClick={()=>canEditProvider?setProviderOpen(!providerOpen):openKyc()}><Atelier motif={canEditProvider?"identity":"freelance"} width={72}/><span><strong>{canEditProvider?"Profil entreprise":"Proposer mes services"}</strong>{!canEditProvider&&<small>{verificationAction}</small>}</span><ChevronDown size={17}/></button>}
      </section>
      {canEditProvider && <section className={styles.providerPanel} id="provider-profile-section" hidden={!providerOpen} aria-label="Mon profil professionnel">
        {providerOpen ? providerProfileManager : null}
      </section>}

      <div className={styles.overviewGrid}>
        <section className={styles.overviewSection} aria-labelledby="raccourcis-membre">
          <div className={styles.heading}><h2 id="raccourcis-membre">Mes raccourcis</h2></div>
          <div className={styles.surface}>{links.map(({ icon: Icon, label, href }) => (
            <Link key={href} href={href} className={styles.settingsLink}>
              <span className={styles.iconBox}><Icon className={styles.icon} /></span>
              <span><strong>{label}</strong></span>
              <ArrowRight className={styles.icon} />
            </Link>
          ))}
          {isAdmin && <Link href="/admin" className={styles.settingsLink}>
            <span className={styles.iconBox}><ShieldCheck className={styles.icon} /></span>
            <span><strong>Administration</strong><small>Espace réservé</small></span><ArrowRight className={styles.icon} />
          </Link>}
          </div>
        </section>

        <section className={styles.overviewSection} aria-labelledby="decouverte-membre">
          <div className={styles.heading}><h2 id="decouverte-membre">À découvrir</h2></div>
          <article className={styles.discovery}>
            {offer ? <>
              <div className={styles.discoveryText}><span className={styles.discoveryLabel}><Tag className={styles.icon} /> Offre en cours</span>
                <h3>{offer.title}</h3>
                <p className={styles.offerPrice}><strong>{formatDisplayPrice(Number(offer.price), money)}</strong><del>{formatDisplayPrice(Number(offer.originalPrice), money)}</del></p>
                <Link className={styles.discoveryAction} href={"/product/" + encodeURIComponent(offer.slug || offer.id)}>Voir l’offre<ArrowRight className={styles.icon} /></Link>
              </div>
              <div className={styles.discoveryCover}><ContentCover src={offer.image || offer.bannerImage} label={offer.title} slug={offer.slug} kind="product" format={offer.fileFormat} /></div>
            </> : <>
              <div className={styles.discoveryText}><span className={styles.discoveryLabel}>Sélection du catalogue</span>
                <h3>Apprendre à votre rythme</h3><p>Parcourez les sujets et choisissez une formation adaptée à vos objectifs.</p>
                <Link className={styles.discoveryAction} href="/academy">Découvrir les formations<ArrowRight className={styles.icon} /></Link>
              </div>
              <Atelier motif="academy" />
            </>}
          </article>
        </section>
      </div>
    </div>
  </section>;
}
