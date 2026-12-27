import type { LedgerRow, ProData } from "./professional";

export const professionalSections = ["home", "products", "courses", "drafts", "sales", "students", "messages", "reviews", "promotions", "storage", "settings"] as const;
export type ProfessionalSection = typeof professionalSections[number];
export function professionalSection(tab: string): ProfessionalSection | "wallet" {
  if (tab === "wallet" || tab === "withdraw") return "wallet";
  if (tab === "shop") return "settings";
  if (tab === "new") return "products";
  return professionalSections.includes(tab as ProfessionalSection) && tab !== "messages" ? tab as ProfessionalSection : "home";
}
export function professionalRows(rows: LedgerRow[], kind: string, wallet: boolean): LedgerRow[] {
  return rows.filter(row => (wallet || row.nature !== "payout") && (!kind || row.kind === kind));
}
export function professionalCanWithdraw(data: ProData, storeId: string | undefined): boolean {
  if (!storeId || !data.kyc) return false;
  const store = data.stores.find(s => s.id === storeId);
  return !!store && store.status === "active" && !store.reconciliationRequired && Number.isSafeInteger(store.available) && store.available >= 2000;
}
