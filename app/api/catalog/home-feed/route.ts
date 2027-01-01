import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { publicProductVisibility, visibleCoursesWhere } from "@/lib/server/ownership";
import { publicStoreWhere } from "@/lib/modules/marketplace/storePublicPolicy";
import { toCourseItem, toProductItem } from "@/lib/data/explorer";
import { decodeHomeFeedCursor, HOME_FEED_BATCH, interleaveFeed, nextPosition, type FeedCursor } from "@/lib/data/homeFeed";

export const dynamic = "force-dynamic";

function afterPosition(cursor: FeedCursor) {
  if (!cursor || cursor === "done") return {};
  const createdAt = new Date(cursor.createdAt);
  return { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: cursor.id } }] };
}

// This is intentionally public even for a signed-in customer, vendor or admin.
// Only lightweight card fields are selected, never deliverables, owner details or moderation notes.
export async function GET(request: NextRequest) {
  let cursor;
  try {
    cursor = decodeHomeFeedCursor(request.nextUrl.searchParams.get("cursor"));
  } catch {
    return Response.json({ error: "Curseur invalide." }, { status: 400 });
  }
  try {
    const [courses, products] = await Promise.all([
      cursor.course === "done" ? Promise.resolve([]) : prisma.course.findMany({
        where: { AND: [visibleCoursesWhere(), { OR: [{ centerId: null }, { center: { is: { status: "active" } } }] }, { OR: [{ instructorId: null }, { instructor: { is: { isActive: true, accountStatus: "active" } } }] }, afterPosition(cursor.course)] },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: HOME_FEED_BATCH + 1,
        select: {
          id: true, title: true, slug: true, image: true,
          price: true, rating: true, reviewsCount: true, level: true, durationHours: true,
          instructorName: true, categoryLabel: true, category: { select: { id: true, code: true, label: true } },
          createdAt: true,
        },
      }),
      cursor.product === "done" ? Promise.resolve([]) : prisma.product.findMany({
        where: { AND: [publicProductVisibility, { type: { notIn: ["course", "service"] } }, { OR: [{ storeId: null }, { store: { is: publicStoreWhere } }] }, { OR: [{ vendorId: null }, { vendor: { is: { isActive: true, accountStatus: "active" } } }] }, afterPosition(cursor.product)] },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: HOME_FEED_BATCH + 1,
        select: {
          id: true, title: true, slug: true, image: true, bannerImage: true,
          price: true, originalPrice: true, rating: true, reviewsCount: true, type: true, typeLabel: true,
          fileFormat: true, fileSize: true, storeName: true, createdAt: true,
        },
      }),
    ]);
    const data = interleaveFeed(
      courses.slice(0, HOME_FEED_BATCH).map((c) => toCourseItem({ ...c, price: Number(c.price) })),
      products.slice(0, HOME_FEED_BATCH).map((p) => toProductItem({ ...p, price: Number(p.price), originalPrice: p.originalPrice === null ? undefined : Number(p.originalPrice) })),
    );
    const next = { course: nextPosition(courses), product: nextPosition(products) };
    return Response.json({
      items: data,
      nextCursor: next.course === "done" && next.product === "done" ? null : JSON.stringify(next),
    }, { headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30" } });
  } catch (error) {
    console.error("[HOME FEED]", error);
    return Response.json({ error: "Catalogue momentanément indisponible." }, { status: 503 });
  }
}
