import { formatMoney, toMinorUnits } from "@/lib/modules/payments/money";

const states: Record<string, { label: string; mood: "neutral" | "waiting" | "good" | "cancelled" }> = {
  draft: { label: "Aperçu", mood: "neutral" },
  pending: { label: "À régler", mood: "waiting" },
  ordered: { label: "Paiement en cours", mood: "waiting" },
  paid: { label: "Réglé", mood: "good" },
  cancelled: { label: "Annulé", mood: "cancelled" },
  expired: { label: "Expiré", mood: "cancelled" },
};
export function quoteStatus(status: string) {
  return Object.prototype.hasOwnProperty.call(states, status) ? states[status] : { label: "Statut indisponible", mood: "neutral" as const };
}
export function canPayChatQuote(status: string, mine: boolean) {
  return !mine && status === "pending";
}
export function quoteNames(mine: boolean, myName?: string, otherName?: string) {
  const self = myName?.trim() || "Vous";
  const other = otherName?.trim();
  return mine ? { sender: self, recipient: other || "Destinataire" } : { sender: other || "Professionnel", recipient: self };
}
export function quoteDraftAmounts(priceUsd: number, discountPercent: number) {
  const originalMinor = toMinorUnits(priceUsd, "USD");
  const percent = Math.max(0, Math.min(90, Math.floor(discountPercent) || 0));
  return { originalMinor, finalMinor: Math.round(originalMinor * (100 - percent) / 100), currency: "USD" };
}
export function quoteMoney(minor: number, currency: string) {
  return formatMoney(minor, currency);
}
