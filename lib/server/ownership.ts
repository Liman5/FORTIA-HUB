import type { Prisma } from "@prisma/client";
/** Never let a legacy address override an explicit foreign key. */
export function ownsCanonicalIdentity(ownerId: string | null | undefined, ownerEmail: unknown, userId: string | null | undefined, userEmail: unknown): boolean {
  if (!userId) return false;
  if (ownerId) return ownerId === userId;
  const email = String(userEmail || '').trim().toLowerCase();
  return !!email && String(ownerEmail || '').trim().toLowerCase() === email;
}
export function ownedStoresWhere(userId: string, userEmail?: string | null): Prisma.StoreWhereInput {
  const email = String(userEmail || '').trim().toLowerCase();
  return { OR: [{ vendorId: userId }, ...(email ? [{ vendorId: null, ownerEmail: { equals: email, mode: 'insensitive' as const } }] : [])] };
}
export function ownedProductsWhere(userId: string, userEmail?: string | null): Prisma.ProductWhereInput {
  return { OR: [{ vendorId: userId }, { vendorId: null, store: { is: ownedStoresWhere(userId,userEmail) } }] };
}
export function ownedOrdersWhere(userId: string, userEmail?: string | null): Prisma.MarketplaceOrderWhereInput {
  const email = String(userEmail || '').trim().toLowerCase();
  return { OR: [{ buyerUserId: userId }, ...(email ? [{ buyerUserId: null, buyerEmail: { equals: email, mode: 'insensitive' as const } }] : [])] };
}

/** Public catalogue only includes approved and unsuspended products; owner sees own drafts. */
export const publicProductVisibility: Prisma.ProductWhereInput = {isPublished:true,isApproved:true,moderationStatus:"ok"};
export function visibleProductsWhere(userId?: string|null,email?: string|null,isContentAdmin=false): Prisma.ProductWhereInput {
 if(isContentAdmin)return {};
 return userId?{OR:[publicProductVisibility,ownedProductsWhere(userId,email)]}:publicProductVisibility;
}
export function visibleCoursesWhere(userId?:string|null,isContentAdmin=false):Prisma.CourseWhereInput {
 const published: Prisma.CourseWhereInput={isPublished:true,moderationStatus:"ok"};
 if(isContentAdmin)return {};
 return userId?{OR:[published,{instructorId:userId},{instructorId:null,center:{is:{ownerId:userId}}}]}:published;
}
