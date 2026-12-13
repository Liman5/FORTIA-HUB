"use client";

// ============================================================
// FORTIA HUB — CONTRAT FRONTEND DES REÇUS DE PAIEMENT
// ------------------------------------------------------------
// Les montants proviennent exclusivement du serveur (commande payée).
// Le PDF est produit côté navigateur (jsPDF) à partir de ces données.
// ============================================================

export interface ReceiptSummary {
  orderId: string;
  orderNumber: string;
  paidAt: string | null;
  currency: string;
  totalMinor: number;
  provider: string;
  providerLabel: string;
  charged: { amountMinor: number; currency: string } | null;
  titles: string[];
  stores?: string[];
  vendors?: string[];
}

export interface ReceiptItem {
  type: string;
  title: string;
  quantity: number;
  totalMinor: number;
  storeName: string;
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
  charged: { amountMinor: number; currency: string } | null;
  items: ReceiptItem[];
}

async function readJson(response: Response): Promise<Record<string, any> | null> {
  return response.json().catch(() => null);
}

/** Liste des reçus (commandes payées) du membre connecté. */
export async function fetchReceipts(): Promise<{
  success: boolean;
  receipts: ReceiptSummary[];
  error?: string;
}> {
  try {
    const response = await fetch("/api/payments/receipts", { cache: "no-store" });
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return {
        success: false,
        receipts: [],
        error: String(json?.error || "Reçus indisponibles."),
      };
    }
    const receipts = Array.isArray(json?.data?.receipts) ? json.data.receipts : [];
    return { success: true, receipts };
  } catch {
    return { success: false, receipts: [], error: "Connexion impossible." };
  }
}

/** Reçu complet d'une commande payée (jeton de retour accepté). */
export async function fetchOrderReceipt(
  orderId: string,
  token?: string
): Promise<OrderReceipt | null> {
  try {
    const query = token ? `?token=${encodeURIComponent(token)}` : "";
    const response = await fetch(
      `/api/payments/receipt/${encodeURIComponent(orderId)}${query}`,
      { cache: "no-store" }
    );
    const json = await readJson(response);
    if (!response.ok || !json?.success || !json?.data?.receipt) return null;
    return json.data.receipt as OrderReceipt;
  } catch {
    return null;
  }
}

/** Télécharge le reçu PDF d'une commande payée. */
export async function downloadOrderReceipt(
  orderId: string,
  token?: string
): Promise<{ ok: boolean; error?: string }> {
  const receipt = await fetchOrderReceipt(orderId, token);
  if (!receipt) {
    return {
      ok: false,
      error: "Reçu indisponible : le paiement de cette commande n'est pas encore confirmé.",
    };
  }
  const { downloadOrderReceiptPdf } = await import("@/lib/utils/pdfGenerator");
  downloadOrderReceiptPdf(receipt);
  return { ok: true };
}
