import type { Prisma } from "@prisma/client";
import { publicStoreImage } from "../../data/storefront";

/** An approved shop stays visible while the seller merely pauses purchases. */
export const publicStoreWhere = {
  status: "active",
  OR: [
    { vendorId: null },
    { vendor: { is: { isActive: true, accountStatus: "active" } } },
  ],
} satisfies Prisma.StoreWhereInput;

export const publicStoreProductWhere = {
  isPublished: true,
  isApproved: true,
  moderationStatus: "ok",
  type: { notIn: ["course", "service"] },
} satisfies Prisma.ProductWhereInput;

export const storefrontSelect = {
  id: true,
  slug: true,
  name: true,
  description: true,
  logo: true,
  banner: true,
  isOpen: true,
  isVerified: true,
  categories: true,
} satisfies Prisma.StoreSelect;

/** Owner and moderation privileges belong to the verified server session, not the URL. */
export function projectMarketplaceStores<T extends {
  id: string; name: string; slug: string; description: string; logo: string; banner: string;
  isOpen: boolean; isVerified: boolean; status: string; categories: string[];
  salesCount: number; ownerEmail: string; vendorId: string | null; vendor?: { isActive: boolean; accountStatus: string } | null;
}>(stores: T[], viewer: { id?: string | null; email?: string | null; isAdmin?: boolean }) {
  return stores.flatMap<Record<string, unknown>>((store) => {
    const canManage = Boolean(viewer.isAdmin ||
      (viewer.id && store.vendorId === viewer.id) ||
      (viewer.email && !store.vendorId && store.ownerEmail.toLowerCase() === viewer.email.toLowerCase()));
    if (canManage) {
      const ownStore: Omit<T, 'vendor'> & { vendor?: T['vendor'] } = { ...store };
      delete ownStore.vendor;
      return [ownStore];
    }
    if (store.status !== "active" || (store.vendorId && (!store.vendor?.isActive || store.vendor.accountStatus !== "active"))) return [];
    return [{
      id: store.id, name: store.name, slug: store.slug, description: store.description,
      logo: publicStoreImage(store.logo), banner: publicStoreImage(store.banner), isOpen: store.isOpen,
      isVerified: store.isVerified, status: store.status, categories: store.categories, salesCount: store.salesCount,
    }];
  });
}
