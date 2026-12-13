// ============================================================
// FORTIA HUB — JETON DE RETOUR DE PAIEMENT
// ------------------------------------------------------------
// Le client revient du guichet SasPay parfois SANS le cookie de session
// (paiement ouvert dans un autre navigateur / WebView). Le `return_url`
// embarque donc un jeton signé, lié à UNE commande et expirant, qui autorise
// uniquement :
//   • GET /api/payments/status/{orderId}
//   • POST /api/payments/sync
//   • GET /api/payments/receipt/{orderId}
// Aucun autre accès n'est accordé : ce jeton ne remplace pas la connexion.
// ============================================================

import { createHmac, timingSafeEqual } from "node:crypto";

/** Durée de vie : 30 jours (un paiement peut être confirmé plus tard). */
const DEFAULT_TTL_SECONDS = 60 * 60 * 24 * 30;

function signingSecret(): string {
  return String(process.env.JWT_SECRET || "").trim();
}

export function createReturnToken(
  orderId: string,
  ttlSeconds: number = DEFAULT_TTL_SECONDS
): string {
  const id = String(orderId || "").trim();
  const secret = signingSecret();
  if (!id || !secret) return "";
  const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
  const mac = createHmac("sha256", secret).update(`${id}.${expiresAt}`).digest("hex");
  return `${expiresAt}.${mac}`;
}

export function verifyReturnToken(
  orderId: string,
  token: string | null | undefined
): boolean {
  const id = String(orderId || "").trim();
  const secret = signingSecret();
  const raw = String(token || "").trim();
  if (!id || !secret || !raw) return false;

  const [expiresRaw, mac] = raw.split(".");
  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || expiresAt * 1000 < Date.now()) return false;

  const expected = createHmac("sha256", secret).update(`${id}.${expiresAt}`).digest("hex");
  const received = Buffer.from(String(mac || ""), "utf8");
  const computed = Buffer.from(expected, "utf8");
  return received.length === computed.length && timingSafeEqual(received, computed);
}
