import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { Atelier } from "@/components/Atelier";
import { FreelanceWorkspace } from "@/components/freelance/FreelanceWorkspace";
import styles from "@/components/freelance/FreelanceWorkspace.module.css";
import { canManageFreelance, isPublicFreelance, type FreelanceWorkspaceData } from "@/lib/data/freelanceWorkspace";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/services/authSession";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Mon espace freelance | FORTIA HUB",
  robots: { index: false, follow: false },
};

export default async function Page() {
  const cookieStore = await cookies();
  const viewer = await getCurrentUser({ cookies: cookieStore } as unknown as NextRequest);
  if (!viewer) redirect("/login?next=%2Ffreelances%2Fespace");

  const account = await prisma.user.findUnique({
    where: { id: viewer.id },
    select: {
      name: true, avatar: true, isActive: true, badge: true, kycStatus: true, accountType: true,
      freelanceProfile: { select: {
        id: true, isDemo: true, name: true, title: true, bio: true, avatar: true, category: true, hourlyRate: true,
        skills: true, location: true, isVisible: true, kycVerified: true, canSellServices: true, completedJobs: true,
        services: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: {
          id: true, title: true, category: true, description: true, startingPrice: true, deliveryDays: true, isActive: true,
        } },
        portfolio: { orderBy: { createdAt: "desc" }, select: { id: true, title: true } },
      } },
    },
  });
  const profile = account?.freelanceProfile;
  const pending = account?.kycStatus === "en_attente";
  const approved = account?.kycStatus === "approuve";
  const allowed = !!account && !profile?.isDemo && canManageFreelance(account, !!profile);
  const data: FreelanceWorkspaceData | null = allowed ? {
    id: profile?.id, name: profile?.name || account.name, avatar: account.avatar || profile?.avatar || "",
    title: profile?.title ?? "", bio: profile?.bio ?? "", category: profile?.category ?? "",
    hourlyRate: Number(profile?.hourlyRate ?? 0), skills: profile?.skills ?? [], location: profile?.location ?? "",
    publicProfile: !!profile && isPublicFreelance(profile),
    completedJobs: profile?.completedJobs ?? null,
    services: profile?.services.map(({ id, startingPrice, ...row }) => ({
      key: id, id, startingPrice: Number(startingPrice), ...row,
    })) ?? [],
    portfolio: profile?.portfolio ?? [],
  } : null;

  return <AppShell>
    <main className={styles.scope}>
      <div className={styles.wrap}>
        <Link href="/member" className={styles.back}><ArrowLeft aria-hidden="true" /> Mon compte</Link>
        <header className={styles.hero}>
          <div><p className={styles.eyebrow}>Espace professionnel</p><h1>Espace freelance</h1>
            <p>Présentez votre expertise et gérez vos prestations depuis un même espace.</p></div>
          <div className={styles.illustration}><Atelier motif="freelance" width={180}/></div>
        </header>
        {data ? <FreelanceWorkspace key={viewer.id + ":" + (data.id || "new")} initial={data} /> :
          <section className={styles.panel}><div className={styles.panelHead}>
            <span className={styles.marker}><ShieldCheck aria-hidden="true" /></span>
            <div><h2>{pending ? "Vérification en cours" : approved ? "Espace réservé aux freelances" : "Vérifiez votre identité"}</h2>
              <p>{pending ? "Votre dossier doit être approuvé avant de gérer une fiche freelance." :
                approved ? "Ce compte n’a pas de rôle freelance autorisé. Retrouvez vos autres espaces professionnels depuis Mon compte." :
                "Une identité approuvée est nécessaire avant de gérer ou publier un profil freelance."}</p></div>
          </div><Link href={approved ? "/member" : "/settings"} className={styles.secondary}>{approved ? "Voir mes espaces" : "Accéder à ma vérification"}</Link></section>}
      </div>
    </main>
  </AppShell>;
}
