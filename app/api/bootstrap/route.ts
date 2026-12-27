import { visibleProductsWhere, visibleCoursesWhere } from "@/lib/server/ownership";
import { canWriteDomain } from "@/lib/shared/adminRoles";
import { NextRequest } from "next/server";
import { jsonSafe } from "@/lib/server/json";
import { prisma } from "@/lib/prisma";
import { publicFreelanceScope } from "@/lib/data/freelanceWorkspace";
import { getCurrentUser } from "@/lib/services/authSession";
import { requireAdmin } from "@/lib/server/requireAdmin";
import { readResponseCache, writeResponseCache } from "@/lib/server/responseCache";
import { toPublicProducts } from "@/lib/modules/marketplace/publicView";
import { projectMarketplaceStores } from "@/lib/modules/marketplace/storePublicPolicy";

import { readSeasonalCampaign } from "@/lib/server/seasonalCampaign";

export const dynamic = "force-dynamic";

/**
 * GET /api/bootstrap
 * ------------------------------------------------------------
 * UNE SEULE requête pour tout le démarrage de l'application :
 *   catalogue (formations + catégories + centres), boutique (boutiques +
 *   produits), services (prestations + freelances + entreprises + blog),
 *   contenu du site, frais, statistiques, notifications globales, bannières.
 *
 * Pourquoi : auparavant le navigateur lançait 5 requêtes en parallèle à
 * chaque ouverture, ce qui saturait le pool PostgreSQL (erreur P2039) et
 * faisait échouer la connexion des utilisateurs.
 *
 * Cache serveur 15 s + cache CDN 15 s (stale-while-revalidate 60 s) pour
 * les visiteurs anonymes. Un membre connecté n'est jamais servi par le CDN
 * (il peut voir ses propres brouillons).
 */
const CACHE_KEY = "GET /api/bootstrap";

export async function GET(req: NextRequest) {
  const hasSession = Boolean(req.cookies.get("fh_session")?.value || req.headers.get("Authorization"));

  const cached = hasSession ? null : readResponseCache(CACHE_KEY);
  if (cached) {
    return new Response(cached, {
      headers: {
        "Content-Type": "application/json",
        "X-Cache": "HIT",
        "Cache-Control": "no-store",
      },
    });
  }

  try {
    const [viewer, admin] = hasSession ? await Promise.all([
      getCurrentUser(req).catch(() => null),
      requireAdmin(req).catch(() => null),
    ]) : [null, null];
    const isAnonymous = !viewer && !admin;
    const canManage = !!admin && canWriteDomain(admin.role,"content");
    const productWhere=visibleProductsWhere(viewer?.id,viewer?.email,canManage);
    const courseWhere=visibleCoursesWhere(viewer?.id,canManage);

    const [
      courses,
      courseCategories,
      trainingCenters,
      courseTotal,
      stores,
      products,
      productTotal,
      servicePackages,
      freelances,
      enterprises,
      blogPosts,
      blogCategories,
      siteContent,
      feeConfig,
      platformStats,
      notifications,
      siteBanners,
      seasonalCampaign,
    ] = await Promise.all([
      prisma.course.findMany({
        where: courseWhere,
        orderBy: [{ createdAt: "desc" }] as any,
        take: 24,
      }).catch(() => [] as never[]),
      prisma.courseCategory.findMany().catch(() => [] as never[]),
      prisma.trainingCenter.findMany({where:canManage?{}:viewer?{OR:[{status:"active"},{ownerId:viewer.id}]}:{status:"active"}}).catch(() => [] as never[]),
      prisma.course.count({where:courseWhere}).catch(() => 0),
      prisma.store.findMany({ orderBy: { createdAt: "desc" }, include: { vendor: { select: { isActive: true, accountStatus: true } } } }).catch(() => [] as never[]),
      prisma.product.findMany({
        where: productWhere,
        orderBy: { createdAt: "desc" } as any,
        take: 60,
      }).catch(() => [] as never[]),
      prisma.product.count({where:productWhere}).catch(() => 0),
      prisma.servicePackage.findMany({ include: { options: true } as any }).catch(() => [] as never[]),
      prisma.freelanceProfile.findMany({ where: publicFreelanceScope, include: { services: { where: { isActive: true } }, portfolio: true } }).catch(() => [] as never[]),
      prisma.enterpriseProfile.findMany({ include: { team: true, portfolio: true, services: true } as any }).catch(() => [] as never[]),
      prisma.blogPost.findMany({
        include: { blogCategory: true } as any,
        orderBy: { date: "desc" } as any,
        take: 24,
      }).catch(() => [] as never[]),
      prisma.blogCategory.findMany().catch(() => [] as never[]),
      prisma.siteContent.findMany().catch(() => [] as never[]),
      prisma.registrationFeeConfig.findFirst().catch(() => null),
      prisma.platformStats.findFirst().catch(() => null),
      prisma.notification
        .findMany({ where: { isGlobal: true }, orderBy: { createdAt: "desc" }, take: 50 })
        .catch(() => [] as never[]),
      prisma.siteBanner
        .findMany({ where: { isActive: true }, orderBy: { displayOrder: "asc" } })
        .catch(() => [] as never[]),
      readSeasonalCampaign(),
    ]);

    // Les coordonnées de retrait ne sortent JAMAIS de l'API publique.
    const publicStores = projectMarketplaceStores(stores, {
      id: viewer?.id, email: viewer?.email, isAdmin: canManage,
    });
    const safeProducts = toPublicProducts(products as Record<string, any>[], {
      viewerId: viewer?.id,
      isAdmin: canManage,
    });

    const response = jsonSafe({
      success: true,
      data: {
        courses,
        courseCategories,
        trainingCenters:trainingCenters.map(c=>canManage||c.ownerId===viewer?.id?c:{id:c.id,centerName:c.centerName,slug:c.slug,description:c.description,logo:c.logo,banner:c.banner,status:c.status,isVerified:c.isVerified}),
        catalogTotal: courseTotal,
        catalogHasMore: (courses as any[]).length < courseTotal,
        stores: publicStores,
        products: safeProducts,
        productTotal,
        servicePackages,
        freelances,
        enterprises,
        blogPosts,
        blogCategories,
        siteContent,
        feeConfig,
        platformStats,
        notifications,
        siteBanners,
        seasonalCampaign,
      },
    });

    const body = await response.text();
    if (!hasSession) writeResponseCache(CACHE_KEY, body);

    return new Response(body, {
      headers: {
        "Content-Type": "application/json",
        "X-Cache": isAnonymous ? "MISS" : "BYPASS",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error: any) {
    console.error("[BOOTSTRAP] Erreur:", error);
    return jsonSafe({ success: false, error: "Démarrage indisponible." }, { status: 500 });
  }
}
