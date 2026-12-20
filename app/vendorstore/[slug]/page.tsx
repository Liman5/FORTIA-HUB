import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { VendorStorePage } from "@/components/pages/VendorStorePage";
import { prisma } from "@/lib/prisma";
import { resolveMoneyConfig } from "@/lib/data/currency";
import { publicCatalogueName, toProductItem } from "@/lib/data/explorer";
import { storeHref } from "@/lib/data/storeSlug";
import { parseStorefrontParams, publicStoreImage, STORE_PAGE_SIZE, storefrontIdentifier, type StorefrontParams } from "@/lib/data/storefront";
import { publicStoreProductWhere, publicStoreWhere, storefrontSelect } from "@/lib/modules/marketplace/storePublicPolicy";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

const findStore = cache(async (param: string) => {
  const key = storefrontIdentifier(param);
  if (!key) return null;
  const bySlug = await prisma.store.findFirst({
    where: { ...publicStoreWhere, slug: key.slug },
    select: storefrontSelect,
  });
  if (bySlug || !key.id) return bySlug;
  return prisma.store.findFirst({ where: { ...publicStoreWhere, id: key.id }, select: storefrontSelect });
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const store = await findStore((await params).slug);
  if (!store) return { title: "Boutique introuvable | FORTIA HUB", robots: { index: false, follow: false } };
  const name = publicCatalogueName([store.name], "Boutique Fortia Hub");
  const description = store.description.trim().slice(0, 155) || "Explorez le catalogue numérique de cette boutique sur Fortia Hub.";
  let canonical: string | undefined;
  try {
    const base = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL;
    if (base) canonical = new URL(storeHref(store), base).href;
  } catch { /* no canonical pointing at a development host */ }
  return {
    title: name + " | Boutique Fortia Hub",
    description,
    ...(canonical ? { alternates: { canonical } } : {}),
  };
}

export default async function Page({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<StorefrontParams>;
}) {
  const { slug } = await params;
  const store = await findStore(slug);
  if (!store) notFound();

  const path = storeHref(store);
  if (slug !== store.slug && storefrontIdentifier(store.slug)) redirect(path);
  const filters = parseStorefrontParams(await searchParams);
  const published: Prisma.ProductWhereInput = { ...publicStoreProductWhere, storeId: store.id };
  const matching: Prisma.ProductWhereInput = {
    ...published,
    ...(filters.category ? { typeLabel: filters.category } : {}),
    ...(filters.query ? { OR: [
      { title: { contains: filters.query, mode: "insensitive" } },
      { description: { contains: filters.query, mode: "insensitive" } },
      { typeLabel: { contains: filters.query, mode: "insensitive" } },
    ] } : {}),
  };
  const [groups, resultCount, currency] = await Promise.all([
    prisma.product.groupBy({ by: ["typeLabel"], where: published, _count: { _all: true }, orderBy: { typeLabel: "asc" } }),
    prisma.product.count({ where: matching }),
    prisma.siteContent.findFirst({ select: { fcfaRate: true, showUsdSecondary: true } }).catch(() => null),
  ]);
  const pageCount = Math.max(1, Math.ceil(resultCount / STORE_PAGE_SIZE));
  const page = Math.min(filters.page, pageCount);
  const products = resultCount > 0 ? await prisma.product.findMany({
    where: matching,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    skip: (page - 1) * STORE_PAGE_SIZE,
    take: STORE_PAGE_SIZE,
    select: {
      id: true, slug: true, title: true, type: true, typeLabel: true, description: true,
      image: true, bannerImage: true, price: true, originalPrice: true, rating: true,
      reviewsCount: true, fileFormat: true, fileSize: true,
    },
  }) : [];
  const name = publicCatalogueName([store.name], "Boutique Fortia Hub");
  const total = groups.reduce((sum, group) => sum + group._count._all, 0);

  return (
    <AppShell>
      <VendorStorePage
        path={path}
        identity={{
          name, description: store.description, logo: publicStoreImage(store.logo),
          banner: publicStoreImage(store.banner), isOpen: store.isOpen, isVerified: store.isVerified,
          categories: store.categories.filter(Boolean).slice(0, 8),
        }}
        catalogue={{
          query: filters.query, category: filters.category, page, pageCount, total, resultCount,
          categories: groups.map((group) => group.typeLabel).filter(Boolean),
          products: products.map((product) => toProductItem({
            ...product, price: Number(product.price), originalPrice: product.originalPrice === null ? null : Number(product.originalPrice),
            rating: Number(product.rating), image: publicStoreImage(product.image), bannerImage: publicStoreImage(product.bannerImage), storeName: name,
          })),
        }}
        money={resolveMoneyConfig(currency)}
      />
    </AppShell>
  );
}
