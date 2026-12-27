// ============================================================
// FORTIA HUB — AFFICHAGE MONÉTAIRE (FCFA principal)
// ------------------------------------------------------------
// Règles :
//   • Les montants enregistrés en base restent en USD : ce module ne
//     modifie AUCUNE valeur, il ne fait que formater un affichage.
//   • Le FCFA (XOF) est la monnaie par défaut ; le profil peut choisir une autre devise.
//   • L'équivalent USD est facultatif, discret, et n'apparaît que si
//     l'administrateur l'active ET qu'un taux est configuré (> 0).
//   • Les références d’affichage ne sont jamais utilisées pour le règlement. Sans taux configuré, aucun équivalent
//     n'est affiché.
// ============================================================

/** Taux par défaut (FCFA pour 1 USD) — identique à la valeur historique. */
export const DEFAULT_CFA_RATE = 600;

/** Display reference snapshot only, never used by settlement.
 * ECB 24 Dec 2026: https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html
 * CBN NFEM 24 Dec 2026: https://www.cbn.gov.ng/rates/exchratebycurrency.html
 */
export const DISPLAY_FX_REFERENCE_DATE = "24/12/2026";
export const DISPLAY_CURRENCIES = [
 {code:"XOF",label:"Franc CFA (XOF / FCFA)"},
 {code:"USD",label:"Dollar américain (USD)"},
 {code:"EUR",label:"Euro (EUR)"},
 {code:"NGN",label:"Naira nigérian (NGN)"},
 {code:"GBP",label:"Livre sterling (GBP)"},
 {code:"CAD",label:"Dollar canadien (CAD)"},
 {code:"CNY",label:"Yuan chinois (CNY)"}
] as const;
export type DisplayCurrency = typeof DISPLAY_CURRENCIES[number]["code"];
const referenceUsdRates = {EUR:1/1.0695, NGN:1397.46, GBP:0.83718/1.0695, CAD:1.5362/1.0695, CNY:7.1433/1.0695} as const;
export function normalizeDisplayCurrency(value:unknown):DisplayCurrency {
 return DISPLAY_CURRENCIES.find(c=>c.code===value)?.code??"XOF";
}
export function displayCurrencyLabel(config:MoneyConfig):string {
 const c=normalizeDisplayCurrency(config.displayCurrency); return c==="XOF"?"FCFA":c;
}
export function convertDisplayUsd(usd:number,config:MoneyConfig):number {
 const c=normalizeDisplayCurrency(config.displayCurrency);
 if(!Number.isFinite(usd))return NaN;
 if(c==="USD")return usd;
 if(c==="XOF")return usdToFcfa(usd,config.rate);
 return usd*referenceUsdRates[c];
}
export interface MoneyConfig {
  /** Optional personal display preference; never a settlement currency. */
  displayCurrency?: DisplayCurrency;
  /** FCFA pour 1 USD (taux d'affichage configuré par l'admin). */
  rate: number;
  /** Afficher « ≈ x USD » sous le prix principal. */
  showSecondaryUsd: boolean;
}

/** Lit la configuration d'affichage depuis le contenu du site. */
export function resolveMoneyConfig(
  siteContent?: { fcfaRate?: number | string | null; showUsdSecondary?: boolean | null } | null
): MoneyConfig {
  const rawRate = Number(siteContent?.fcfaRate);
  const rate = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : DEFAULT_CFA_RATE;
  return {
    rate,
    showSecondaryUsd: siteContent?.showUsdSecondary === true && rate > 0,
  };
}

/** Montant FCFA (entier) à partir d'un montant USD. */
export function usdToFcfa(usd: number, rate: number = DEFAULT_CFA_RATE): number {
  const amount = Number(usd) || 0;
  const safeRate = Number.isFinite(rate) && rate > 0 ? rate : DEFAULT_CFA_RATE;
  return Math.round(amount * safeRate);
}

/** « 25 000 FCFA » (ou « Gratuit » si le montant est nul). */
export function formatFcfa(usd: number, rate: number = DEFAULT_CFA_RATE): string {
  const amount = Number(usd) || 0;
  if (amount <= 0) return "Gratuit";
  return `${usdToFcfa(amount, rate).toLocaleString("fr-FR")} FCFA`;
}

/**
 * Prix principal + éventuel équivalent USD discret.
 * Retourne `{ primary, secondary? }` — `secondary` est absent si l'option
 * est désactivée : un seul prix est alors affiché.
 */
export function formatPricePair(
  usd: number,
  config: MoneyConfig
): { primary: string; secondary?: string } {
  const amount = Number(usd) || 0;
  const primary = formatDisplayPrice(amount, config);
  if (config.displayCurrency === "USD") return { primary };
  if (amount <= 0 || !config.showSecondaryUsd) return { primary };
  const secondary = `≈ ${amount.toLocaleString("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} USD`;
  return { primary, secondary };
}

/** Display a monetary amount originating in major USD, not in cents or CFA.
 * Zero/negative accounting amounts are preserved (not labeled as free).
 * A missing/invalid value is not presented as a numeric zero. */
export function formatDisplayUsd(usdMajor: number, config: MoneyConfig): string {
  if (!Number.isFinite(usdMajor)) return "—";
  const currency = normalizeDisplayCurrency(config.displayCurrency);
  const converted = convertDisplayUsd(usdMajor, config);
  if (!Number.isFinite(converted)) return "—";
  if (currency === "XOF") return converted.toLocaleString("fr-FR") + " FCFA";
  const number = converted.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (currency === "USD" ? "" : "≈ ") + number + " " + currency;
}

/** Display a price whose source is explicitly a major-USD catalogue amount. */
export function formatDisplayPrice(usdMajor: number, config: MoneyConfig): string {
  if (!Number.isFinite(usdMajor)) return "Prix non renseigné";
  return usdMajor === 0 ? "Gratuit" : formatDisplayUsd(usdMajor, config);
}

/** Display an amount originating in whole XOF. Never convert XOF twice. */
export function formatDisplayXof(xof: number, config: MoneyConfig): string {
  if (!Number.isFinite(xof)) return "—";
  const rate = Number.isFinite(config.rate) && config.rate > 0 ? config.rate : DEFAULT_CFA_RATE;
  return normalizeDisplayCurrency(config.displayCurrency) !== "XOF"
    ? formatDisplayUsd(xof / rate, config)
    : Math.round(xof).toLocaleString("fr-FR") + " FCFA";
}

/** Presentation of the actual gateway amount; no estimate or currency conversion. */
export function formatGatewayAmount(minor: number, currency?: string): string {
  const normalized = String(currency || "").trim().toUpperCase();
  const value = Number(minor);
  if (!Number.isFinite(value)) return "—";
  if (normalized === "XOF") return value.toLocaleString("fr-FR") + " FCFA";
  if (!/^[A-Z]{3}$/.test(normalized)) return "—";
  const formatter = new Intl.NumberFormat("fr-FR", { style: "currency", currency: normalized });
  return formatter.format(value / (10 ** (formatter.resolvedOptions().maximumFractionDigits ?? 2)));
}
