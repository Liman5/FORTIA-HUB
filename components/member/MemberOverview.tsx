"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, BriefcaseBusiness, Bell, LifeBuoy, Receipt, Settings, ShieldCheck, Wallet, LayoutDashboard } from "lucide-react";
import { useFavorites } from "@/lib/store/favoritesStore";
import type { MarketplaceOrder, MarketplaceProduct, TrainingCenter, UserProfile, VendorStore } from "@/lib/types";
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

export function MemberOverview({ user, kycStatus, badgeType, orders, ownedStore, instructorStatus, providerTypeLabel, providerEligible, providerHasProfile, isAdmin, providerProfileManager, openKyc, openVendor, openInstructor }: Props) {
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
  const freelanceHref = "/freelances/espace";

  return <section className={styles.scope}>
    <div className={styles.wrap+" "+styles.compact}>
      <ProfileHeader user={user} kycStatus={kycStatus} badgeType={badgeType} onOpenKyc={openKyc}
        stats={{ courses: new Set((user.enrolledCourseIds ?? []).filter(Boolean)).size, favorites, purchases: bought.size, certificates: user.earnedCertificates?.length ?? 0 }} />

      {canEditProvider && <section className={styles.providerPanel} id="provider-profile-section" hidden={!providerOpen} aria-label="Mon profil professionnel">
        {providerOpen ? providerProfileManager : null}
      </section>}

      <div>
        <section className={styles.overviewSection} aria-label="Options du compte">
          
          <div className={styles.surface}>
          {[
            ...(sellerActive||sellerSuspended||sellerWaiting||instructorActive||instructorWaiting||instructorSuspended ? [{icon:LayoutDashboard,label:"Espace professionnel",href:"/professional"}]:[]),
            ...(sellerActive||sellerSuspended||instructorActive||instructorSuspended ? [{icon:Wallet,label:"Portefeuille",href:"/professional/wallet"}]:[]),
            ...(providerHasProfile && providerTypeLabel!=="entreprise" ? [{icon:BriefcaseBusiness,label:"Espace freelance",href:freelanceHref}]:[]),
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
