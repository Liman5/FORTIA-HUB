"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, BriefcaseBusiness, Bell, FileText, LockKeyhole, LifeBuoy, Receipt, Settings, ShieldCheck, Wallet } from "lucide-react";
import { useFavorites } from "@/lib/store/favoritesStore";
import { LEGAL_TERMS_URL, LEGAL_PRIVACY_URL } from "@/lib/data/legal";
import type { MarketplaceOrder, MarketplaceProduct, TrainingCenter, UserProfile, VendorStore } from "@/lib/types";
import { Atelier } from "../Atelier";
import { CurrencySelector } from "@/components/ui/CurrencySelector";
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
  vendorPending?:boolean;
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
 {icon:FileText,label:"Conditions d’utilisation",href:LEGAL_TERMS_URL},
 {icon:LockKeyhole,label:"Politique de confidentialité",href:LEGAL_PRIVACY_URL},
 {icon:LifeBuoy,label:"Assistance",href:"/assistance"}
] as const;

export function MemberOverview({ user, kycStatus, badgeType, orders, ownedStore, instructorStatus, providerTypeLabel, providerEligible, providerHasProfile, freelanceEligible, vendorPending, isAdmin, providerProfileManager, openKyc, openVendor, openInstructor }: Props) {
  const [providerOpen, setProviderOpen] = useState(false);
  const { count: favorites } = useFavorites();
  const bought = new Set((user.purchasedProductIds ?? []).filter(Boolean));
  for (const order of orders) {
    const ownsOrder = order.buyerUserId && user.id ? order.buyerUserId === user.id
      : !!user.email && order.buyerEmail?.toLowerCase() === user.email.toLowerCase();
    if (ownsOrder && order.status === "Payé" && order.productId && (!order.saleScope || order.saleScope === "digital_product")) bought.add(order.productId);
  }
  const sellerActive = ownedStore?.status === "active";
  const sellerWaiting = ownedStore?.status === "pending";
  const sellerSuspended = ownedStore?.status === "suspended";
  const instructorSuspended = instructorStatus === "suspended" || instructorStatus === "banned";
  const instructorActive = instructorStatus === "active";
  const instructorWaiting = instructorStatus === "pending";
  const canEditProvider = providerTypeLabel === "entreprise" && providerEligible && !!providerProfileManager;
  const professional=sellerActive||sellerSuspended||instructorActive||instructorSuspended;
  const showFreelance=(providerHasProfile&&providerTypeLabel!=="entreprise")||freelanceEligible;

  return <section className={styles.scope}>
    <div className={styles.wrap+" "+styles.compact}>
      <ProfileHeader professional={professional||showFreelance} user={user} kycStatus={kycStatus} badgeType={badgeType} onOpenKyc={openKyc}
        stats={{ courses: new Set((user.enrolledCourseIds ?? []).filter(Boolean)).size, favorites, purchases: bought.size, certificates: user.earnedCertificates?.length ?? 0 }} />

      <nav className={styles.destinations} aria-label="Activités professionnelles">
        <Link href="/professional"><Atelier motif="shop" width={84}/><strong>Mon espace professionnel</strong><small>{kycStatus==="approuve"?"Produits, formations et prestations":kycStatus==="en_attente"?"Suivre ma vérification":"Une seule vérification pour toutes les activités"}</small></Link>
      </nav>
      {canEditProvider && <section className={styles.providerPanel} id="provider-profile-section" hidden={!providerOpen} aria-label="Mon profil professionnel">
        {providerOpen ? providerProfileManager : null}
      </section>}

      <div>
        <section className={styles.overviewSection} aria-label="Options du compte">
          
          <div className={styles.surface}>
            <CurrencySelector className="block p-4 border-b border-current/10" />
          {[
            ...(professional ? [{icon:Wallet,label:"Portefeuille",href:"/professional/wallet"}]:[]),
            ...links
          ].map(({ icon: Icon, label, href }) => (
            <Link key={href} href={href} className={styles.settingsLink}>
              <span className={styles.iconBox}><Icon className={styles.icon} /></span>
              <span><strong>{label}</strong></span>
              <ArrowRight className={styles.icon} />
            </Link>
          ))}
          {canEditProvider&&<button className={styles.settingsLink} type="button" aria-expanded={providerOpen} onClick={()=>setProviderOpen(!providerOpen)}><span className={styles.iconBox}><BriefcaseBusiness className={styles.icon}/></span><strong>Profil entreprise</strong><ArrowRight className={styles.icon}/></button>}
          {isAdmin && <Link href="/admin" className={styles.settingsLink}>
            <span className={styles.iconBox}><ShieldCheck className={styles.icon} /></span>
            <span><strong>Administration</strong><small>Espace réservé</small></span><ArrowRight className={styles.icon} />
          </Link>}
          </div>
        </section>


      </div>
    </div>
  </section>;
}
