"use client";
import { activeOfflineOwner } from "./offlineSession";
import { saveOfflineSnapshot, offlineText, removeOfflineSnapshot, type LocalReceipt } from "./offlineSnapshots";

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
  const owner=activeOfflineOwner();
  try {
    const response = await fetch("/api/payments/receipts", { cache: "no-store" });
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      if(owner && [401,403].includes(response.status)) void removeOfflineSnapshot(owner,"receipts");
      return {
        success: false,
        receipts: [],
        error: String(json?.error || "Reçus indisponibles."),
      };
    }
    const receipts = Array.isArray(json?.data?.receipts) ? json.data.receipts : [];
    if(owner&&json?.data?.owner!==owner){void removeOfflineSnapshot(owner,"receipts");return {success:false,receipts:[],error:"Session modifiée."};}
    if(owner&&activeOfflineOwner()===owner&&json?.data?.owner===owner) void saveOfflineSnapshot(owner,"receipts",receipts.slice(0,100).map((r:ReceiptSummary):LocalReceipt=>({orderNumber:offlineText(r.orderNumber,80),paidAt:offlineText(r.paidAt,50),currency:offlineText(r.currency,3),totalMinor:Number.isSafeInteger(r.totalMinor)?r.totalMinor:0,titles:Array.isArray(r.titles)?r.titles.slice(0,16).map(x=>offlineText(x,120)):[],providerLabel:offlineText(r.providerLabel,80)})));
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
