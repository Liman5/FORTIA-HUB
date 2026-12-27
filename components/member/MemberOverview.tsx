"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, BriefcaseBusiness, ChevronDown, Compass, GraduationCap, Heart, Library, Lock, Receipt, Settings, ShieldCheck, Store, Tag } from "lucide-react";
import { useAppStore } from "@/lib/store/AppStore";
import { useFavorites } from "@/lib/store/favoritesStore";
import { formatDisplayPrice } from "@/lib/data/currency";
import { useDisplayMoneyConfig } from "@/lib/store/useDisplayCurrency";
import { NON_DIGITAL_TYPES } from "@/lib/data/productCategories";
import type { MarketplaceOrder, MarketplaceProduct, TrainingCenter, UserProfile, VendorStore } from "@/lib/types";
import { ContentCover } from "@/components/discovery/ContentCover";
import { MemberArt } from "./MemberArt";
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
  { icon: Library, label: "Ma bibliothèque", description: "Formations, produits et attestations", href: "/library" },
  { icon: Heart, label: "Mes favoris", description: "Vos contenus enregistrés", href: "/favorites" },
  { icon: Receipt, label: "Reçus et paiements", description: "Retrouver vos justificatifs", href: "/library?onglet=receipts" },
  { icon: Compass, label: "Explorer le catalogue", description: "Formations et produits numériques", href: "/decouvrir" },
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

  const eligibleLabel = kycStatus === "en_attente" ? "Vérification en cours"
    : kycStatus === "rejete" ? "Dossier à corriger" : "Identité à vérifier";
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
    <div className={styles.wrap}>
      <div className={styles.overviewTop}>
        <p className={styles.eyebrow}>Mon espace personnel</p>
        <Link href="/settings" className={styles.secondary}><Settings className={styles.icon} /> Paramètres du compte</Link>
      </div>
      <ProfileHeader user={user} kycStatus={kycStatus} badgeType={badgeType} onOpenKyc={openKyc}
        stats={{ courses: new Set((user.enrolledCourseIds ?? []).filter(Boolean)).size, favorites, purchases: bought.size, certificates: user.earnedCertificates?.length ?? 0 }} />

      <section className={styles.overviewSection} aria-labelledby="espaces-professionnels">
        <div className={styles.heading}>
          <div><span className={styles.eyebrow}>Vendre · Accompagner · Enseigner</span><h2 id="espaces-professionnels">Mes espaces professionnels</h2></div>
        </div>
        <div className={styles.roleGrid}>
          <article className={styles.roleCard} data-role="seller">
            <div className={styles.roleTop}><span className={styles.roleIcon}><Store className={styles.icon} /></span>
              <MemberArt motif="products" className={styles.roleArt} /></div>
            <span className={styles.roleStatus} data-state={sellerActive ? "active" : sellerWaiting ? "pending" : sellerSuspended ? "blocked" : "new"}>
              {sellerActive ? "Boutique active" : sellerWaiting ? "Approbation en cours" : sellerSuspended ? "Boutique suspendue" : providerEligible ? "Disponible" : eligibleLabel}
            </span>
            <span className={styles.roleStatus} data-state={instructorSuspended?"blocked":instructorActive?"active":instructorWaiting?"pending":"new"}>{instructorSuspended?"Centre suspendu":instructorActive?"Centre actif":instructorWaiting?"Centre en attente":"Formations"}</span>
            <h3>Mon espace professionnel</h3>
            <p>Produits numériques, formations et FORTIA WALLET.</p>
            <Link href="/professional" className={styles.roleAction}>Ouvrir le tableau de bord<ArrowRight className={styles.icon}/></Link>
          </article>

          <article className={styles.roleCard} data-role="freelance">
            <div className={styles.roleTop}><span className={styles.roleIcon}><BriefcaseBusiness className={styles.icon} /></span>
              <MemberArt motif="account" className={styles.roleArt} /></div>
            <span className={styles.roleStatus} data-state={providerHasProfile ? "active" : "new"}>{providerHasProfile ? "Profil professionnel créé" : canEditProvider || freelanceEligible ? "Disponible" : eligibleLabel}</span>
            <h3>{providerTypeLabel === "entreprise" ? "Espace entreprise" : "Espace freelance"}</h3>
            <p>Présentez votre expertise, vos prestations et votre profil public aux clients.</p>
            {providerTypeLabel !== "entreprise" && (freelanceEligible || providerHasProfile) ?
              <Link href={freelanceHref} className={styles.roleAction}>
                {providerTypeLabel === "freelance" ? "Gérer mon profil freelance" : "Ouvrir mon espace freelance"}<ArrowRight className={styles.icon} />
              </Link> :
              <button type="button" className={styles.roleAction} aria-expanded={canEditProvider ? providerOpen : undefined}
                aria-controls={canEditProvider ? "provider-profile-section" : undefined}
                onClick={() => canEditProvider ? setProviderOpen(value => !value) : openKyc()}>
                {canEditProvider ? providerOpen ? "Fermer mon profil" : "Gérer mon profil" : verificationAction}
                {canEditProvider ? <ChevronDown className={styles.icon} /> : <ArrowRight className={styles.icon} />}
              </button>}
          </article>


        </div>
      </section>

      {canEditProvider && <section className={styles.providerPanel} id="provider-profile-section" hidden={!providerOpen} aria-label="Mon profil professionnel">
        {providerOpen ? providerProfileManager : null}
      </section>}

      <div className={styles.overviewGrid}>
        <section className={styles.overviewSection} aria-labelledby="raccourcis-membre">
          <div className={styles.heading}><h2 id="raccourcis-membre">Mes raccourcis</h2></div>
          <div className={styles.surface}>{links.map(({ icon: Icon, label, description, href }) => (
            <Link key={href} href={href} className={styles.settingsLink}>
              <span className={styles.iconBox}><Icon className={styles.icon} /></span>
              <span><strong>{label}</strong><small>{description}</small></span>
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
              <MemberArt motif="courses" className={styles.discoveryArt} />
            </>}
          </article>
        </section>
      </div>
    </div>
  </section>;
}
