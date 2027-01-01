import { NextRequest, NextResponse } from "next/server";
import { ownedOrdersWhere } from "@/lib/server/ownership";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/services/authSession";
import { buildOrderReceipt, loadReceiptParties } from "@/lib/modules/payments/receipts";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";

export const dynamic = "force-dynamic";

/**
 * GET /api/payments/receipts
 * Liste des commandes PAYÉES du membre connecté, avec le reçu associé.
 * (Lecture seule : aucun droit n'est accordé ni modifié ici.)
 */
export const GET = withApiRoute(async (req: NextRequest) => {
  const user = await getCurrentUser(req).catch(() => null);
  if (!user) throw unauthorizedError();

  const email = String(user.email || "").toLowerCase();
  const orders = await prisma.marketplaceOrder.findMany({
    where: {
      status: "Paye",
      ...ownedOrdersWhere(user.id,email),
    },
    orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
    take: 60,
    include: {
      items: {
        select: {
          itemType: true,
          title: true,
          quantity: true,
          totalMinor: true,
          resourceId: true,
        },
      },
      payments: {
        select: { provider: true, status: true, gatewayResponse: true },
        orderBy: { createdAt: "desc" },
        take: 3,
      },
    },
  });

  // Boutiques et vendeurs de tous les articles (une seule passe).
  const parties = await loadReceiptParties(orders.flatMap((order) => order.items));

  const receipts = orders.map((order) => {
    const receipt = buildOrderReceipt(order, parties);
    return {
      orderId: receipt.orderId,
      orderNumber: receipt.orderNumber,
      paidAt: receipt.paidAt,
      currency: receipt.currency,
      totalMinor: receipt.totalMinor,
      provider: receipt.provider,
      providerLabel: receipt.providerLabel,
      charged: receipt.charged,
      titles: receipt.items.map((item) => item.title),
      stores: Array.from(new Set(receipt.items.map((item) => item.storeName))),
      vendors: Array.from(new Set(receipt.items.map((item) => item.vendorName))),
    };
  });

  return NextResponse.json({ success: true, data: { receipts,owner:user.id } },{headers:{"Cache-Control":"private,no-store"}});
});
