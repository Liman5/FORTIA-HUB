import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * GET /api/messages/quote-options
 * Contenus que le professionnel connecté peut proposer en devis :
 * ses formations (formateur propriétaire ou centre) et ses produits.
 */
export const GET = withApiRoute(async (req: NextRequest) => {
  const user = await getCurrentUser(req).catch(() => null);
  if (!user) throw unauthorizedError();

  const email = String(user.email || "").toLowerCase();

  const [courses, products] = await Promise.all([
    prisma.course.findMany({
      where: {
        isPublished: true,
        OR: [{ instructorId: user.id }, { center: { ownerId: user.id } }],
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, title: true, price: true, image: true },
    }),
    prisma.product.findMany({
      where: {
        isPublished: true,
        OR: [
          { vendorId: user.id },
          { store: { vendorId: user.id } },
          ...(email ? [{ store: { ownerEmail: email } }] : []),
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, title: true, price: true, image: true },
    }),
  ]);

  return NextResponse.json({
    success: true,
    data: {
      courses: courses.map((c) => ({
        id: c.id,
        title: c.title,
        priceUsd: Number(c.price || 0),
        image: c.image || "",
      })),
      products: products.map((p) => ({
        id: p.id,
        title: p.title,
        priceUsd: Number(p.price || 0),
        image: p.image || "",
      })),
    },
  });
});
