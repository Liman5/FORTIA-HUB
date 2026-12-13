// ============================================================
// FORTIA HUB — REÇUS DE PAIEMENT
// ------------------------------------------------------------
// Construit un reçu à partir d'une commande payée. Aucun prix n'est
// recalculé ici : tout provient de la commande serveur (totalMinor).
// Le montant réellement débité (conversion fournisseur, ex. USD → XOF)
// est conservé dans gatewayResponse.providerCharged.
// ============================================================

import { getPaymentProvider } from "./providers";

export interface OrderReceiptItem {
  type: string;
  title: string;
  quantity: number;
  totalMinor: number;
}

export interface OrderReceipt {
  orderId: string;
  orderNumber: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  currency: string;
  subtotalMinor: number;
  totalMinor: number;
  paidAt: string | null;
  provider: string;
  providerLabel: string;
  /** Montant effectivement débité si le fournisseur a converti la devise. */
  charged: { amountMinor: number; currency: string } | null;
  items: OrderReceiptItem[];
}

interface ReceiptOrderLike {
  id: string;
  orderNumber: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  currency: string;
  subtotalMinor: number;
  totalMinor: number;
  paidAt: Date | null;
  items: Array<{ itemType: string; title: string; quantity: number; totalMinor: number }>;
  payments?: Array<{ provider: string; status: string; gatewayResponse: unknown }>;
}

export function buildOrderReceipt(order: ReceiptOrderLike): OrderReceipt {
  const payments = order.payments || [];
  const payment =
    payments.find((entry) => entry.status === "Valide") || payments[0] || null;
  const provider = payment?.provider || "free";
  const gateway = (payment?.gatewayResponse || {}) as Record<string, unknown>;
  const chargedRaw = gateway.providerCharged as
    | { amountMinor?: unknown; currency?: unknown }
    | undefined;

  const charged =
    chargedRaw && chargedRaw.amountMinor !== undefined && chargedRaw.currency
      ? {
          amountMinor: Number(chargedRaw.amountMinor) || 0,
          currency: String(chargedRaw.currency).toUpperCase(),
        }
      : null;

  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    buyerName: order.buyerName || "Client FORTIA",
    buyerEmail: order.buyerEmail || "",
    buyerPhone: order.buyerPhone || "",
    currency: order.currency || "USD",
    subtotalMinor: order.subtotalMinor,
    totalMinor: order.totalMinor,
    paidAt: order.paidAt ? order.paidAt.toISOString() : null,
    provider,
    providerLabel: getPaymentProvider(provider)?.label || "Paiement en ligne",
    charged,
    items: order.items.map((item) => ({
      type: item.itemType,
      title: item.title,
      quantity: item.quantity,
      totalMinor: item.totalMinor,
    })),
  };
}
