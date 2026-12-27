import { projectKycSubmission } from "@/lib/data/kycProjection";
import { normalizeAdminRole } from "@/lib/shared/adminRoles";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, unauthorizedResponse } from "@/lib/server/requireAdmin";

export const dynamic = "force-dynamic";

/**
 * GET /api/platform/admin-sync
 * ⚠️ ENDPOINT RÉSERVÉ À L'ADMINISTRATION.
 *
 * Renvoie les collections sensibles qui ne sont PLUS exposées par
 * `/api/platform/sync` :
 *   • marketplaceOrders       → nom / email / téléphone des acheteurs
 *   • payoutRequests          → coordonnées de retrait (Wave, OM, IBAN, USDT)
 *   • kycSubmissions          → dossiers d'identité
 *   • postPurchaseSupport     → messages clients
 *   • vendorApplications      → candidatures vendeurs
 *   • serviceQuotes           → demandes de devis
 *   • instructorCommissions   → données financières formateurs
 *   • instructorStoragePurchases
 *   • platformConfig          → configuration interne
 *   • stores                  → AVEC les coordonnées de paiement
 *   • courses / catégories / centres de formation → gestion du catalogue
 *   • products                → catalogue de la boutique (brouillons inclus)
 *   • users                   → comptes (JAMAIS le mot de passe)
 *   • servicePackages, freelances, enterprises, blogPosts → contenu éditorial
 *   • certificates            → attestations réellement délivrées
 *
 * Toutes ces données viennent de la BASE : aucune valeur fictive.
 *
 * Authentification : token admin (`Authorization: Bearer …`) OU utilisateur
 * connecté dont le rôle est `admin` — vérifié côté serveur.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) {
    return unauthorizedResponse("Accès réservé à l'administration.");
  }

  const role = normalizeAdminRole(admin.role);
  const all = role === "superadmin" || role === "general";
  const finance = all || role === "financier";
  const kyc = all || role === "kyc";
  try {
    const [
      marketplaceOrders,
      payoutRequests,
      kycSubmissions,
      postPurchaseSupport,
      vendorApplications,
      serviceQuotes,
      instructorCommissions,
      instructorStoragePurchases,
      platformConfig,
      stores,
      courses,
      courseCategories,
      trainingCenters,
      products,
      users,
      servicePackages,
      freelances,
      enterprises,
      blogPosts,
      blogCategories,
      certificates,
    ] = await Promise.all([
      prisma.marketplaceOrder.findMany({ orderBy: { createdAt: "desc" }, include: { items: { select: { id: true, itemType: true, totalMinor: true, quantity: true } }, refunds: { select: { status: true } } } }),
      prisma.payoutRequest.findMany({ orderBy: { requestedAt: "desc" } }),
      prisma.kycSubmission.findMany({ orderBy: { submittedAt: "desc" } }),
      prisma.postPurchaseSupport.findMany({ orderBy: { submittedAt: "desc" } }),
      prisma.vendorApplication.findMany({ orderBy: { submittedAt: "desc" } }),
      prisma.serviceQuote.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.instructorCommission.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.instructorStoragePurchase.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.platformConfig.findMany({
        where: { key: { in: ["public:seasonal-campaign"] } },
      }),
      prisma.store.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.course.findMany({
        include: { category: true, chapters: { include: { lessons: true } } },
        orderBy: { createdAt: "desc" },
      }),
      prisma.courseCategory.findMany({ orderBy: { displayOrder: "asc" } }),
      prisma.trainingCenter.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.product.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.user.findMany({
        // ⚠️ JAMAIS le mot de passe ni les secrets
        select: {
          id: true,
          email: true,
          name: true,
          phone: true,
          avatar: true,
          accountType: true,
          badge: true,
          badgeLabel: true,
          kycStatus: true,
          isActive: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.servicePackage.findMany({ include: { options: true } }),
      prisma.freelanceProfile.findMany({ include: { services: true } }),
      prisma.enterpriseProfile.findMany({ include: { services: true } }),
      prisma.blogPost.findMany({ orderBy: { date: "desc" } }),
      prisma.blogCategory.findMany(),
      prisma.certificate.findMany({ orderBy: { createdAt: "desc" } }).catch(() => [] as never[]),
    ]);

    const body = JSON.stringify(
      {
        success: true,
        admin: { id: admin.id, email: admin.email, role: admin.role },
        data: {
          marketplaceOrders: finance ? marketplaceOrders : [],
          payoutRequests: finance ? payoutRequests : [],
          // 🔐 Le hash du code de verrouillage KYC ne quitte JAMAIS le serveur.
          kycSubmissions: (kyc ? kycSubmissions : []).map(sub=>projectKycSubmission(sub)),
          postPurchaseSupport: all ? postPurchaseSupport : [],
          vendorApplications: all ? vendorApplications : [],
          serviceQuotes: all ? serviceQuotes : [],
          instructorCommissions: finance ? instructorCommissions : [],
          instructorStoragePurchases: finance ? instructorStoragePurchases : [],
          platformConfig: all ? platformConfig : [],
          // Les coordonnées de paiement sont légitimes ici (administration)
          stores: all ? stores : [],
          courses: all ? courses : [],
          courseCategories: all ? courseCategories : [],
          trainingCenters: all ? trainingCenters : [],
          products: all ? products : [],
          users: all ? users : [],
          servicePackages: all ? servicePackages : [],
          freelances: all ? freelances : [],
          enterprises: all ? enterprises : [],
          blogPosts: all ? blogPosts : [],
          blogCategories: all ? blogCategories : [],
          certificates: all ? certificates : [],
        },
      },
      (_key, value) => (typeof value === "bigint" ? Number(value.toString()) : value)
    );

    return new NextResponse(body, {
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch (error: any) {
    console.error("[ADMIN SYNC] Erreur:", error);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}
