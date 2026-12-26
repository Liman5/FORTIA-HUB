import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/services/authSession";
import { requireAdmin } from "@/lib/server/requireAdmin";
import { getOrderById, getOrderForUser } from "@/lib/modules/payments/orders";
import { verifyReturnToken } from "@/lib/modules/payments/returnToken";
import { paymentErrorResponse } from "@/lib/modules/payments/http";

export const dynamic = "force-dynamic";

function uiStatus(status: string): string {
  switch (status) {
    case "Paye":
      return "paid";
    case "Echoue":
      return "failed";
    case "Rembourse":
      return "refunded";
    case "Annule":
      return "cancelled";
    default:
      return "pending";
  }
}

/** GET /api/payments/status/[orderId] — statut réel (aucun droit accordé ici). */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await params;
    const user = await getCurrentUser(req).catch(() => null);
    // Jeton signé du return_url : accès limité à CETTE commande, même sans
    // cookie de session (retour depuis un autre navigateur / WebView).
    const tokenValid = verifyReturnToken(orderId, req.nextUrl.searchParams.get("token"));

    if (!user && !tokenValid) {
      return NextResponse.json(
        { success: false, error: "Authentification requise.", code: "AUTH_REQUIRED" },
        { status: 401 }
      );
    }

    const admin = user ? await requireAdmin(req).catch(() => null) : null;
    const order = user
      ? await getOrderForUser(orderId, {
          userId: user.id,
          email: user.email,
          isAdmin: !!admin,
        })
      : await getOrderById(orderId);

    // Lien direct vers la ressource achetée (redirection après paiement).
    const courseIds = order.items
      .filter((item) => item.itemType === "course" && item.resourceId)
      .map((item) => String(item.resourceId));
    const productIds = order.items
      .filter((item) => item.itemType === "product" && item.resourceId)
      .map((item) => String(item.resourceId));

    const [courses, products] = await Promise.all([
      courseIds.length
        ? prisma.course.findMany({
            where: { id: { in: courseIds } },
            select: { id: true, slug: true },
          })
        : Promise.resolve([]),
      productIds.length
        ? prisma.product.findMany({
            where: { id: { in: productIds } },
            select: { id: true, slug: true },
          })
        : Promise.resolve([]),
    ]);

    const courseSlugs = new Map(courses.map((row) => [row.id, row.slug]));
    const productSlugs = new Map(products.map((row) => [row.id, row.slug]));

    const hrefOf = (item: { itemType: string; resourceId: string | null }): string => {
      const resourceId = String(item.resourceId || "");
      if (item.itemType === "course") {
        const slug = courseSlugs.get(resourceId);
        return slug ? `/course/${encodeURIComponent(slug)}/learn` : "/library";
      }
      if (item.itemType === "product") {
        const slug = productSlugs.get(resourceId);
        return slug ? `/product/${encodeURIComponent(slug)}` : "/library";
      }
      return "/library";
    };

    return NextResponse.json({
      success: true,
      data: {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        paymentStatus: uiStatus(order.status),
        currency: order.currency,
        subtotalMinor: order.subtotalMinor,
        totalMinor: order.totalMinor,
        paidAt: order.paidAt,
        createdAt: order.createdAt,
        items: order.items.map((item) => ({
          type: item.itemType,
          title: item.title,
          resourceId: item.resourceId,
          quantity: item.quantity,
          totalMinor: item.totalMinor,
          href: hrefOf(item),
        })),
        payments: order.payments.map((payment) => ({
          id: payment.id,
          provider: payment.provider,
          status: payment.status,
          amountMinor: payment.amountMinor,
          currency: payment.currency,
          checkoutUrl: payment.checkoutUrl,
          confirmedAt: payment.confirmedAt,
          failureReason: payment.failureReason,
          createdAt: payment.createdAt,
        })),
        refunds: order.refunds.map((refund) => ({
          id: refund.id,
          amountMinor: refund.amountMinor,
          currency: refund.currency,
          status: refund.status,
          reason: refund.reason,
          createdAt: refund.createdAt,
        })),
        subscription: order.subscription,
      },
    });
  } catch (error) {
    return paymentErrorResponse(error);
  }
}
