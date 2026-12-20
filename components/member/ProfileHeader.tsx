"use client";

import Link from "next/link";
import { BadgeCheck, Pencil, ShieldCheck } from "lucide-react";
import type { UserProfile } from "@/lib/types";
import styles from "./MemberExperience.module.css";

export function ProfileHeader({
  user, badgeType, kycStatus, stats, onOpenKyc, onEdit,
}: {
  user: UserProfile;
  badgeType?: "green" | "gold" | "none";
  kycStatus: UserProfile["kycStatus"];
  stats: { courses: number; certificates: number; purchases: number; favorites: number };
  onOpenKyc?: () => void;
  onEdit: () => void;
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

  return <header className={styles.profileCard + " " + styles.profileNavy}>
    <div className={styles.profileTop}>
      <div className={styles.avatar}>{user.avatar ? <img src={user.avatar} alt="" /> : initials}</div>
      <div>
        <span className={styles.eyebrow}>Fortia Hub · Mon compte</span>
        <h1>{name}</h1>
        <div className={styles.credentials}>
          {verified || !onOpenKyc
            ? <span className={styles.credential} data-good={verified}>{verification}</span>
            : <button type="button" onClick={onOpenKyc} className={styles.credential}>{verification}</button>}
          {qualified && <span className={styles.credential} data-good="true"><BadgeCheck />{badgeType === "gold" ? "Entreprise vérifiée" : "Profil qualifié"}</span>}
        </div>
      </div>
      <button type="button" className={styles.secondary} onClick={onEdit}><Pencil className={styles.icon} />Modifier le profil</button>
    </div>
    <nav className={styles.personalStats} aria-label="Activité personnelle">
      {activity.map(([label, value, href]) => <Link href={href} key={label}><strong>{value}</strong><span>{label}</span></Link>)}
    </nav>
  </header>;
}
