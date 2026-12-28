"use client";

import Link from "next/link";
import { BadgeCheck, Camera, ShieldCheck, GraduationCap, ShoppingBag, Award, Heart } from "lucide-react";
import { accountKindLabel } from "@/lib/data/registrationAccount";
import type { UserProfile } from "@/lib/types";
import styles from "./MemberExperience.module.css";

export function ProfileHeader({
  user, badgeType, kycStatus, stats, onOpenKyc,professional,
}: {
  user: UserProfile; professional?:boolean;
  badgeType?: "green" | "gold" | "none";
  kycStatus: UserProfile["kycStatus"];
  stats: { courses: number; certificates: number; purchases: number; favorites: number };
  onOpenKyc?: () => void;
}) {
  const qualified = badgeType === "green" || badgeType === "gold";
  const verified = kycStatus === "approuve";
  const kycLabel = verified ? "Identité vérifiée"
    : kycStatus === "en_attente" ? "Vérification en cours"
    : kycStatus === "rejete" ? "Vérification à compléter" : "Identité non vérifiée";
  const name = user.name?.trim() || "Membre";
  const initials = name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
  const activity = [
    ["Formations", stats.courses, "/library?onglet=courses"],
    ["Achats", stats.purchases, "/library?onglet=products"],
    ["Attestations", stats.certificates, "/library?onglet=certificates"],
    ["Favoris", stats.favorites, "/favorites"],
  ] as const;
  const verification = <><ShieldCheck />{kycLabel}</>;

  return <header className={styles.portrait}>
    <div className={styles.wave}><h1>Mon compte</h1><p>Gérez votre profil et vos activités</p>
      <svg aria-hidden="true" viewBox="0 0 380 90" preserveAspectRatio="none"><path d="M0 89 Q270 62 380 0V90H0" fill="#ffc954"/><path d="M0 89 C115 12 250 78 380 19V90H0" fill="var(--fh-surface)"/></svg>
    </div>
    <div className={styles.bio}>
      <Link className={styles.photo} href="/settings?modifier=1#coordonnees" aria-label="Modifier mon profil">{user.avatar ? <img src={user.avatar} alt="" /> : initials}<i><Camera size={17}/></i></Link>
      <div><h2>{name} {verified&&<BadgeCheck size={20} fill="#1766e6" color="white" aria-label="Identité vérifiée"/>}</h2>
        {<strong>Compte {accountKindLabel(user.accountType).toLowerCase()}</strong>}
        {professional&&<small>Activité professionnelle</small>}
        {(!verified||!professional)&&<button type="button" disabled={verified||!onOpenKyc} onClick={onOpenKyc}>{verification}</button>}
        {qualified&&!professional&&<small>{badgeType==="gold"?"Entreprise vérifiée":"Profil qualifié"}</small>}
      </div>
    </div>
    <nav className={styles.activityStrip} aria-label="Activité personnelle">
      {activity.map(([label,value,href],index)=>{const Icon=[GraduationCap,ShoppingBag,Award,Heart][index];return <Link href={href} key={label}><Icon size={21}/><b>{value}</b><span>{label}</span></Link>})}
    </nav>
  </header>;
}
