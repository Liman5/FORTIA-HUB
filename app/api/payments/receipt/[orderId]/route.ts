import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/services/authSession";
import { getOrderForUser } from "@/lib/modules/payments/orders";
import { buildOrderReceipt, loadReceiptParties } from "@/lib/modules/payments/receipts";
import { AppError, unauthorizedError, withApiRoute } from "@/lib/server/errors";

export const dynamic = "force-dynamic";

/**
 * GET /api/payments/receipt/[orderId]
 * Reçu complet d'une commande PAYÉE, réservé à son acheteur (ou un admin).
 * Un reçu n'existe que si le paiement a réellement été confirmé.
 */
export const GET = withApiRoute(
  async (req: NextRequest, context: { params: Promise<{ orderId: string }> }) => {
    const user = await getCurrentUser(req).catch(() => null);
    if (!user) throw unauthorizedError();

    const { orderId } = await context.params;
    const order = await getOrderForUser(orderId, {
      userId: user.id,
      email: user.email,
    });

    if (order.status !== "Paye") {
      throw new AppError(
        409,
        "RECEIPT_NOT_AVAILABLE",
        "Aucun reçu : le paiement de cette commande n'est pas confirmé."
      );
    }

    const payments = await prisma.paymentTransaction.findMany({
      where: { orderId: order.id },
      orderBy: { createdAt: "desc" },
      take: 3,
      select: { provider: true, status: true, gatewayResponse: true },
    });

    const receipt = buildOrderReceipt(
      { ...order, payments },
      await loadReceiptParties(order.items)
    );
    return NextResponse.json({ success: true, data: { receipt } });
  }
);
