import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { cache } from "react";
import type { NextRequest } from "next/server";
import { AppShell } from "@/components/layout/AppShell";
import { ProductDetail } from "@/components/pages/ProductDetail";
import { ReviewsSection } from "@/components/reviews/ReviewsSection";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/services/authSession";
import { requireAdmin } from "@/lib/server/requireAdmin";
import { hasEntitlement } from "@/lib/modules/payments/entitlements";
import { storeHref } from "@/lib/data/storeSlug";
import { publicCatalogueName } from "@/lib/data/explorer";
import { publicStoreWhere } from "@/lib/modules/marketplace/storePublicPolicy";

export const dynamic = "force-dynamic";

/**
 * Fiche produit — /product/[slug]
 * ------------------------------------------------------------
 * Rendue CÔTÉ SERVEUR (données lues directement en base) : la page existe,
 * est partageable et référençable, même sans JavaScript.
 * Les parties interactives (panier, téléchargement sécurisé) sont confiées au
 * composant client `ProductDetail`.
 */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = await findProduct(slug);

  return {
    title: product ? `${product.title} | FORTIA HUB` : "Produit | FORTIA HUB",
    description: product?.description || "Produit numérique disponible sur FORTIA HUB.",
  };
}

/**
 * Lecture unique par requête (`cache`) : les métadonnées et la page
 * partagent la même requête, au lieu d'en lancer deux.
 */
const findProduct = cache(async (slug: string) => {
  // Les slugs réels peuvent contenir « & », « : » ou des accents : selon le
  // navigateur, le paramètre arrive encodé ou décodé. On teste les deux formes.
  const candidates = Array.from(
    new Set([
      slug,
      (() => {
        try {
          return decodeURIComponent(slug);
        } catch {
          return slug;
        }
      })(),
    ])
  );

  // La colonne `id` est un UUID : on ne l'interroge que si la valeur y ressemble
  // (sinon PostgreSQL rejette la comparaison et la requête entière échoue).
  const looksLikeUuid = (value: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

  const filters: { slug?: { in: string[] }; id?: { in: string[] } }[] = [
    { slug: { in: candidates } },
  ];
  const uuids = candidates.filter(looksLikeUuid);
  if (uuids.length > 0) filters.push({ id: { in: uuids } });

  return prisma.product
    .findFirst({
      where: { OR: filters },
      include: { files: { orderBy: { displayOrder: "asc" } } },
    })
    .catch(() => null);
});

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = await findProduct(slug);

  if (!product) {
    notFound();
  }

  // Qui regarde ? (session utilisateur + admin, via cookies HttpOnly)
  const cookieStore = await cookies();
  const requestLike = { cookies: cookieStore } as unknown as NextRequest;
  const [viewer, admin] = await Promise.all([
    getCurrentUser(requestLike).catch(() => null),
    requireAdmin(requestLike).catch(() => null),
  ]);
  const isOwner = !!product.vendorId && product.vendorId === viewer?.id;

  // Un produit NON PUBLIÉ reste accessible à son vendeur et à l'administration,
  // mais jamais à un visiteur anonyme (ni à un autre utilisateur).
  if (!product.isPublished && !admin && !isOwner) {
    notFound();
  }

  // Les fichiers livrables ne sont envoyés au navigateur QUE si l'accès est réel.
  const [entitled] = viewer?.id
    ? await Promise.all([
        hasEntitlement(viewer.id, "product", product.id).catch(() => false),
      ])
    : [false];
  const hasAccess =
    !!admin ||
    isOwner ||
    (Number(product.price) === 0 && product.isPublished) ||
    entitled ||
    (!!viewer?.id && (viewer.purchasedProductIds || []).includes(product.id));

  let features: string[] = [];
  try {
    const parsed = JSON.parse(String(product.features || "[]"));
    if (Array.isArray(parsed)) features = parsed.map((f: unknown) => String(f));
  } catch {
    features = [];
  }

  const publicStore = product.storeId ? await prisma.store.findFirst({
    where: { id: product.storeId, ...publicStoreWhere },
    select: { id: true, slug: true, name: true, isOpen: true },
  }) : null;
  const serialized = {
    id: product.id,
    slug: product.slug,
    title: product.title,
    typeLabel: product.typeLabel || String(product.type),
    description: product.description || "",
    fullDescription: product.fullDescription || "",
    price: Number(product.price || 0),
    originalPrice: product.originalPrice ? Number(product.originalPrice) : null,
    rating: Number(product.rating || 0),
    reviewsCount: Number(product.reviewsCount || 0),
    salesCount: Number(product.salesCount || 0),
    image: product.image || "",
    bannerImage: product.bannerImage || "",
    images: Array.isArray(product.images)
      ? (product.images as unknown[]).map((item) => String(item)).filter(Boolean)
      : [],
    fileFormat: product.fileFormat || "",
    fileSize: product.fileSize || "",
    features,
    storeName: publicCatalogueName([publicStore?.name, product.storeName], ""),
    storeHref: publicStore ? storeHref(publicStore) : null,
    storeAcceptsOrders: !product.storeId || Boolean(publicStore?.isOpen),
    storeLogo: product.storeLogo || "",
    createdAt: product.createdAt ? product.createdAt.toISOString() : "",
    files: hasAccess
      ? (product.files || []).map((file) => ({
          id: file.id,
          fileName: file.fileName,
          fileUrl: file.fileUrl,
          fileSize: file.fileSize || "",
          mimeType: file.mimeType || "",
        }))
      : [],
  };

  // Le bouton « Contacter le vendeur » est intégré aux actions de la fiche
  // (visible sans faire défiler) — masqué pour le vendeur lui-même.
  const canContactSeller = Boolean(product.vendorId || product.storeId) && product.vendorId !== viewer?.id;

  return (
    <AppShell>
      <ProductDetail product={serialized} canContactSeller={canContactSeller} />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-12 space-y-4">
        <ReviewsSection type="product" targetId={serialized.id} />
      </div>
    </AppShell>
  );
}
