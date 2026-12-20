import { cache } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, BookOpen, FileDown, Sparkles } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { CampaignArtwork } from "@/components/campaign/CampaignArtwork";
import { campaignLook, campaignTarget } from "@/components/campaign/campaignPresentation";
import { readSeasonalCampaign } from "@/lib/server/seasonalCampaign";
import { prisma } from "@/lib/prisma";
import { courseDetailHref } from "@/lib/data/courseLearnLink";
import { productHref } from "@/lib/data/explorer";
import { publicStoreProductWhere, publicStoreWhere } from "@/lib/modules/marketplace/storePublicPolicy";
import styles from "@/components/campaign/SeasonalCampaign.module.css";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";
const readCampaign = cache(readSeasonalCampaign);

export async function generateMetadata() {
  const campaign = await readCampaign();
  const look = campaignLook[campaign.event];
  return {
    title: campaign.enabled ? (campaign.title || look.title) + " | Fortia Hub" : "Campagne | Fortia Hub",
    description: campaign.enabled ? look.detail : "Découvrez les formations et les produits numériques Fortia Hub.",
    ...(!campaign.enabled && { robots: { index: false, follow: true } }),
  };
}

const courseWhere = {
  isPublished: true,
  moderationStatus: "ok",
  OR: [
    { instructorId: null },
    { instructor: { is: { isActive: true, accountStatus: "active" } } },
  ],
} satisfies Prisma.CourseWhereInput;

async function resolveOffer(configured: string) {
  if (configured === "/marketplace") {
    return { href: "/marketplace", label: "Explorer les produits numériques", title: "", icon: FileDown };
  }
  if (configured === "/academy") {
    return { href: "/academy", label: "Explorer les formations", title: "", icon: BookOpen };
  }
  const target = campaignTarget(configured);
  if (target?.kind === "product") {
    const product = await prisma.product.findFirst({
      where: {
        slug: target.slug,
        ...publicStoreProductWhere,
        OR: [{ storeId: null }, { store: { is: { ...publicStoreWhere, isOpen: true } } }],
      },
      select: { id: true, slug: true, title: true },
    }).catch(() => null);
    if (product) return { href: productHref(product), label: "Voir le produit", title: product.title, icon: FileDown };
  }

  const preferred = target?.kind === "course" ? target.slug : "formation-en-informatique-2";
  const course = await prisma.course.findFirst({
    where: { slug: preferred, ...courseWhere },
    select: { id: true, slug: true, title: true },
  }).catch(() => null);
  if (course) return { href: courseDetailHref(course), label: "Voir la formation", title: course.title, icon: BookOpen };
  // A deleted, unpublished, suspended or mistyped target must not become a dead link.
  return { href: "/academy", label: "Explorer les formations", title: "", icon: BookOpen };
}

export default async function Page() {
  const campaign = await readCampaign();
  const enabled = campaign.enabled && campaign.event !== "off";
  const look = campaignLook[enabled ? campaign.event : "off"];
  const offer = enabled ? await resolveOffer(campaign.ctaHref) : null;
  const OfferIcon = offer?.icon || BookOpen;
  const imageUrl = enabled && campaign.event === "noel"
    ? campaign.imageUrl || "/fortia-banners/fortia-accueil-personnes.webp" : campaign.imageUrl;
  return (
    <AppShell>
      <section className={styles.page} aria-labelledby="campaign-title">
        <div className={styles.pageWrap}>
          <Link className={styles.back} href="/"><ArrowLeft size={17} aria-hidden="true" /> Retour à l’accueil</Link>
          {enabled && offer ? (
            <div className={styles.hero} data-campaign-theme={campaign.event}>
              <div className={styles.heroCopy}>
                <p className={styles.eyebrow}><Sparkles size={15} aria-hidden="true" /> {look.label}</p>
                <h1 id="campaign-title">{campaign.title || look.title}</h1>
                <p className={styles.description}>{look.detail}</p>
                {offer.title && <p className={styles.offer}><OfferIcon size={18} aria-hidden="true" /><span>{offer.title}</span></p>}
                <div className={styles.actions}>
                  <Link href={offer.href} className={styles.primary}>{offer.label} <ArrowRight size={17} aria-hidden="true" /></Link>
                  {offer.href !== "/marketplace" ? <Link href="/marketplace" className={styles.secondary}>Voir la boutique</Link> : <Link href="/academy" className={styles.secondary}>Voir les formations</Link>}
                </div>
              </div>
              <CampaignArtwork event={campaign.event} imageUrl={imageUrl} priority />
            </div>
          ) : (
            <div className={styles.inactive}>
              <Sparkles size={27} aria-hidden="true" />
              <h1 id="campaign-title">Aucune campagne en cours</h1>
              <p>Les formations et les produits numériques restent accessibles.</p>
              <Link href="/academy" className={styles.primary}>Explorer les formations <ArrowRight size={17} aria-hidden="true" /></Link>
            </div>
          )}
        </div>
      </section>
    </AppShell>
  );
}
