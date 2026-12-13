// ============================================================
// FORTIA HUB — REÇUS DE PAIEMENT
// ------------------------------------------------------------
// Construit un reçu à partir d'une commande payée. Aucun prix n'est
// recalculé ici : tout provient de la commande serveur (totalMinor).
// Chaque ligne porte le nom de l'article, sa boutique et son vendeur
// (produit → boutique/vendeur ; formation → école/formateur).
// ============================================================

import { prisma } from "@/lib/prisma";
import { getPaymentProvider } from "./providers";

export interface OrderReceiptItem {
  type: string;
  title: string;
  quantity: number;
  totalMinor: number;
  /** Boutique d'origine (produit) ou école/centre (formation). */
  storeName: string;
  /** Vendeur (produit) ou formateur (formation). */
  vendorName: string;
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
  items: Array<{
    itemType: string;
    title: string;
    quantity: number;
    totalMinor: number;
    resourceId?: string | null;
  }>;
  payments?: Array<{ provider: string; status: string; gatewayResponse: unknown }>;
}

export interface ReceiptPartyInfo {
  storeName: string;
  vendorName: string;
}

export type ReceiptParties = Map<string, ReceiptPartyInfo>;

export function receiptPartyKey(itemType: string, resourceId: string | null): string {
  return `${itemType}:${resourceId || ""}`;
}

export function buildOrderReceipt(
  order: ReceiptOrderLike,
  parties: ReceiptParties = new Map()
): OrderReceipt {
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
    items: order.items.map((item) => {
      const info = parties.get(receiptPartyKey(item.itemType, item.resourceId || null));
      return {
        type: item.itemType,
        title: item.title,
        quantity: item.quantity,
        totalMinor: item.totalMinor,
        storeName: info?.storeName || "FORTIA HUB",
        vendorName: info?.vendorName || "FORTIA HUB",
      };
    }),
  };
}

/**
 * Charge en une seule passe les boutiques/vendeurs (produits) et les
 * écoles/formateurs (formations) de tous les articles — évite le N+1
 * quand on liste plusieurs reçus.
 */
export async function loadReceiptParties(
  items: Array<{ itemType: string; resourceId?: string | null }>
): Promise<ReceiptParties> {
  const parties: ReceiptParties = new Map();

  const productIds = Array.from(
    new Set(
      items
        .filter((item) => item.itemType === "product" && item.resourceId)
        .map((item) => String(item.resourceId))
    )
  );
  const courseIds = Array.from(
    new Set(
      items
        .filter((item) => item.itemType === "course" && item.resourceId)
        .map((item) => String(item.resourceId))
    )
  );

  if (productIds.length > 0) {
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: {
        id: true,
        storeName: true,
        store: {
          select: {
            name: true,
            ownerName: true,
            vendor: { select: { name: true } },
          },
        },
        vendor: { select: { name: true } },
      },
    });

    for (const product of products) {
      parties.set(receiptPartyKey("product", product.id), {
        storeName: product.store?.name || product.storeName || "FORTIA HUB",
        vendorName:
          product.store?.ownerName ||
          product.store?.vendor?.name ||
          product.vendor?.name ||
          "FORTIA HUB",
      });
    }
  }

  if (courseIds.length > 0) {
    const courses = await prisma.course.findMany({
      where: { id: { in: courseIds } },
      select: { id: true, instructorName: true, centerId: true },
    });

    const centerIds = Array.from(
      new Set(courses.map((course) => course.centerId).filter(Boolean) as string[])
    );
    const centers = centerIds.length
      ? await prisma.trainingCenter.findMany({
          where: { id: { in: centerIds } },
          select: { id: true, centerName: true },
        })
      : [];
    const centerNames = new Map(centers.map((center) => [center.id, center.centerName]));

    for (const course of courses) {
      parties.set(receiptPartyKey("course", course.id), {
        storeName:
          (course.centerId ? centerNames.get(course.centerId) : "") || "FORTIA HUB Académie",
        vendorName: course.instructorName || "FORTIA HUB",
      });
    }
  }

  return parties;
}

