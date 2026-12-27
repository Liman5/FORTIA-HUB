// ============================================================
// FORTIA HUB — ADAPTATEUR SASPAY (Phase 2)
// ------------------------------------------------------------
// Encaissement par page de paiement hébergée (mobile money + carte) :
//   POST {base}/checkout-sessions/            → checkout_url à rediriger
//   GET  {base}/checkout-sessions/{id}/status/ → transaction liée (rapprochement)
//   POST /webhooks/saspay                      → confirmation signée (HMAC)
//
// Variables d'environnement :
//   SASPAY_SECRET_KEY                 sk_test_… / sk_live_…
//   SASPAY_API_BASE_URL               https://sandbox-api.saspay.me/api/v1
//                                     https://api.saspay.me/api/v1
//   SASPAY_WEBHOOK_SECRET             signing_secret du webhook
//   SASPAY_WEBHOOK_TOLERANCE_SECONDS  défaut 300
//   SASPAY_COUNTRY                    code ISO2 présélectionné (optionnel)
//
// Doc : https://docs.saspay.me/api-reference/payments/checkout-create
// ============================================================

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { currencyExponent, fromMinorUnits, normalizeCurrency, strictCurrency, strictMinorFromMajor } from "../money";
import {
  PaymentError,
  type CreateCheckoutInput,
  type CreateCheckoutResult,
  type ParsedProviderEvent,
  type PaymentProvider,
} from "../types";

const LIVE_BASE_URL = "https://api.saspay.me/api/v1";
const SANDBOX_BASE_URL = "https://sandbox-api.saspay.me/api/v1";
const DEFAULT_TOLERANCE_SECONDS = 300;
const REQUEST_TIMEOUT_MS = 20_000;

function secretKey(): string {
  return String(process.env.SASPAY_SECRET_KEY || "").trim();
}

function webhookSecret(): string {
  return String(process.env.SASPAY_WEBHOOK_SECRET || "").trim();
}

function toleranceSeconds(): number {
  const parsed = Number(process.env.SASPAY_WEBHOOK_TOLERANCE_SECONDS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TOLERANCE_SECONDS;
}

/**
 * Base URL réellement appelée — c'est elle (et non le préfixe de la clé) qui
 * détermine sandbox/live (doc SasPay : « Mode Sandbox »).
 */
export function saspayBaseUrl(): string {
  const configured = String(process.env.SASPAY_API_BASE_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  return secretKey().startsWith("sk_test_") ? SANDBOX_BASE_URL : LIVE_BASE_URL;
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Événements SasPay → événements internes (les autres sont ignorés). */
const EVENT_TYPES: Record<string, ParsedProviderEvent["type"]> = {
  "transaction.success": "payment_succeeded",
  "transaction.failed": "payment_failed",
  "transaction.cancelled": "payment_failed",
  "transaction.created": "ignored",
  "webhook.test": "ignored",
};

/** Appel API typé : enveloppe SasPay `{ success, data, code }`, erreurs traduites. */
async function apiRequest(
  path: string,
  init: RequestInit = {}
): Promise<Record<string, unknown>> {
  const key = secretKey();
  if (!key) {
    throw new PaymentError(
      503,
      "PROVIDER_NOT_CONFIGURED",
      "SasPay n'est pas configuré sur le serveur."
    );
  }

  let response: Response;
  try {
    response = await fetch(`${saspayBaseUrl()}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(init.headers || {}),
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new PaymentError(502, "PROVIDER_UNREACHABLE", "SasPay est injoignable pour le moment.");
  }

  const json = (await response.json().catch(() => null)) as Record<string, any> | null;
  if (!response.ok || json?.success === false) {
    const message = String(
      json?.error?.message || json?.message || "SasPay a refusé la requête."
    );
    throw new PaymentError(502, "PROVIDER_ERROR", message.slice(0, 300));
  }
  return (json?.data || json || {}) as Record<string, unknown>;
}

export interface SaspaySessionStatus {
  status: string;
  transactionId: string;
  transactionStatus: string;
  transactionReference: string;
}

/**
 * Statut d'une session de checkout : permet de relier une session (notre
 * `providerRef`) à l'identifiant de transaction envoyé par le webhook.
 * « Filet de sécurité » recommandé par la doc si un webhook n'arrive jamais.
 */
export async function fetchSaspayCheckoutStatus(
  sessionId: string
): Promise<SaspaySessionStatus | null> {
  const id = String(sessionId || "").trim();
  if (!id) return null;
  try {
    const data = await apiRequest(
      `/checkout-sessions/${encodeURIComponent(id)}/status/`,
      { method: "GET" }
    );
    return {
      status: String(data.status || ""),
      transactionId: String(data.transaction_id || ""),
      transactionStatus: String(data.transaction_status || ""),
      transactionReference: String(data.transaction_reference || ""),
    };
  } catch (error) {
    if (error instanceof PaymentError && error.code === "PROVIDER_NOT_CONFIGURED") throw error;
    return null;
  }
}

export interface SaspayCheckoutSession {
  id: string;
  amount: string;
  currency: string;
  status: string;
  metadata: Record<string, unknown>;
  transactionStatus: string;
  transactionReference: string;
  paidAt: string | null;
}

/**
 * Détail d'une session de checkout (GET /checkout-sessions/{id}/) :
 * montant/devise demandés + metadata + transaction associée.
 * Sert de « filet de sécurité » quand un webhook n'arrive pas.
 */
export async function fetchSaspayCheckoutSession(
  sessionId: string
): Promise<SaspayCheckoutSession | null> {
  const id = String(sessionId || "").trim();
  if (!id) return null;
  try {
    const data = await apiRequest(`/checkout-sessions/${encodeURIComponent(id)}/`, {
      method: "GET",
    });
    const transaction = (
      data.transaction && typeof data.transaction === "object" ? data.transaction : {}
    ) as Record<string, unknown>;

    return {
      id: String(data.id || id),
      amount: String(data.amount || ""),
      currency: String(data.currency || ""),
      status: String(data.status || ""),
      metadata: (
        data.metadata && typeof data.metadata === "object" ? data.metadata : {}
      ) as Record<string, unknown>,
      transactionStatus: String(transaction.status || ""),
      transactionReference: String(transaction.reference || ""),
      paidAt: data.paid_at ? String(data.paid_at) : null,
    };
  } catch (error) {
    if (error instanceof PaymentError && error.code === "PROVIDER_NOT_CONFIGURED") throw error;
    return null;
  }
}

/** The retrieved provider session must be the locally created session, with its exact metadata and requested amount. */
export function verifiedSaspaySession(session:SaspayCheckoutSession, payment:{id:string;providerRef:string|null;amountMinor:number;currency:string}): boolean {
  const currency=strictCurrency(session.currency);
  return !!payment.providerRef && session.id===payment.providerRef && String(session.metadata.paymentId||"")===payment.id && !!currency && currency===strictCurrency(payment.currency) && strictMinorFromMajor(session.amount,currency)===payment.amountMinor && (session.status.toUpperCase()==="PAID"||session.transactionStatus.toUpperCase()==="SUCCESS");
}
export const saspayProvider: PaymentProvider = {
  code: "saspay",
  label: "Mobile Money / Carte (SasPay)",

  isConfigured(): boolean {
    return !!secretKey() && !!webhookSecret();
  },

  async createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult> {
    if (!this.isConfigured()) {
      throw new PaymentError(
        503,
        "PROVIDER_NOT_CONFIGURED",
        "SasPay n'est pas configuré sur le serveur."
      );
    }

    const currency = normalizeCurrency(input.currency);
    const amount = fromMinorUnits(input.amountMinor, currency).toFixed(
      currencyExponent(currency)
    );
    const country = String(process.env.SASPAY_COUNTRY || "").trim().toUpperCase();

    const data = await apiRequest("/checkout-sessions/", {
      method: "POST",
      body: JSON.stringify({
        amount,
        currency,
        description:
          (input.description || "").slice(0, 200) || `Commande ${input.orderNumber}`,
        ...(country ? { country } : {}),
        customer_email: input.customerEmail,
        customer_name: (input.customerName || "").trim() || "Client FORTIA",
        customer_phone: (input.customerPhone || "").trim(),
        return_url: input.successUrl,
        // Traçabilité : retrouvée dans le webhook si SasPay la propage.
        metadata: {
          paymentId: input.paymentId,
          orderId: input.orderId,
          orderNumber: input.orderNumber,
        },
      }),
    });

    const providerRef = String(data.id || "").trim();
    const checkoutUrl = String(data.checkout_url || "").trim();
    if (!providerRef || !checkoutUrl) {
      throw new PaymentError(
        502,
        "PROVIDER_ERROR",
        "SasPay n'a pas renvoyé de page de paiement."
      );
    }

    return { providerRef, checkoutUrl, raw: data };
  },

  async verifyWebhook(rawBody: string, headers: Headers): Promise<ParsedProviderEvent> {
    const secret = webhookSecret();
    if (!secret) {
      throw new PaymentError(
        503,
        "PROVIDER_NOT_CONFIGURED",
        "Webhook SasPay non configuré sur le serveur."
      );
    }

    const timestamp = String(headers.get("x-webhook-timestamp") || "").trim();
    const signature = String(headers.get("x-webhook-signature") || "").trim().toLowerCase();
    if (!timestamp || !signature) {
      throw new PaymentError(
        400,
        "MISSING_SIGNATURE_HEADERS",
        "En-têtes X-Webhook-Timestamp / X-Webhook-Signature manquants."
      );
    }

    // Contrôle 1 — âge de l'horodatage (anti-rejeu).
    const now = Math.floor(Date.now() / 1000);
    const receivedAt = Number(timestamp);
    if (!Number.isFinite(receivedAt) || Math.abs(now - receivedAt) > toleranceSeconds()) {
      throw new PaymentError(403, "STALE_TIMESTAMP", "Horodatage du webhook hors tolérance.");
    }

    // Contrôle 2 — signature HMAC-SHA256 de "<timestamp>.<corps brut>".
    const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
    if (!safeEqual(signature, expected)) {
      throw new PaymentError(403, "INVALID_SIGNATURE", "Signature du webhook invalide.");
    }

    let payload: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Enveloppe JSON inattendue.");
      }
      payload = parsed as Record<string, unknown>;
    } catch {
      throw new PaymentError(400, "INVALID_PAYLOAD", "Corps du webhook illisible.");
    }

    const eventName = String(
      payload.event || headers.get("x-webhook-event") || ""
    ).trim();
    const data = (
      payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)
        ? payload.data
        : {}
    ) as Record<string, unknown>;

    const currency = strictCurrency(data.currency) || undefined;
    const amountMinor = strictMinorFromMajor(data.amount,currency);
    const metadata = (
      data.metadata && typeof data.metadata === "object"
        ? data.metadata
        : {}
    ) as Record<string, unknown>;

    const identity = String(data.id || data.reference || "").trim();
    const eventId = identity
      ? `${eventName}:${identity}`
      : `${eventName}:${createHash("sha256").update(rawBody).digest("hex")}`;

    return {
      eventId,
      type: EVENT_TYPES[eventName] || "ignored",
      providerRef: String(data.reference || data.id || "").trim(),
      amountMinor,
      currency,
      paymentId: metadata.paymentId ? String(metadata.paymentId) : undefined,
      metadata,
      raw: payload,
    };
  },
};
