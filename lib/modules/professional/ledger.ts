import type { saleLabels } from "@/lib/data/professional";
export { saleLabels } from "@/lib/data/professional";
export type { LedgerRow, ProData } from "@/lib/data/professional";
export type ProductHold = {
  orderId: string;
  itemId: string;
  storeId: string;
  gross: number;
  fee: number;
  until: number;
  status: "pending" | "blocked" | "released";
};
export type SaleState = "pending" | "blocked" | "available" | "refunded";
export type OrderCondition = { status: string; refunds: { status: string }[] };
export function saleState(
  hold: Pick<ProductHold, "status" | "until">,
  order: OrderCondition | undefined,
  clock = Date.now(),
): SaleState {
  if (order?.status === "Rembourse") return "refunded";
  if (
    !order ||
    order.status !== "Paye" ||
    order.refunds.some((r) => r.status !== "failed") ||
    hold.status === "blocked" || !Number.isSafeInteger(hold.until)
  )
    return "blocked";
  return hold.status === "released" || hold.until <= clock
    ? "available"
    : "pending";
}
export function allocation(totals: number[], cost: number) {
  const sum = totals.reduce((a, b) => a + b, 0);
  if (!sum) return totals.map(() => 0);
  let cursor = 0;
  return totals.map((n) => {
    const start = cursor;
    cursor += n;
    return Math.round((cursor * cost) / sum) - Math.round((start * cost) / sum);
  });
}
export function payoutCapacity(
  balance: number,
  reserved: number,
  holds: { amount: number; state: SaleState }[],
) {
  // Paid withdrawals have already decreased the stored balance. New product credits are net of fees.
  if (!Number.isSafeInteger(balance) || !Number.isSafeInteger(reserved) || reserved < 0 ||
      holds.some((h) => !Number.isSafeInteger(h.amount) || h.amount < 0)) return 0;
  const unavailable = holds.reduce(
    (sum, h) => (h.state === "available" ? sum : sum + h.amount),
    0,
  );
  return Math.max(0, balance - reserved - unavailable);
}
export function provenPayoutCapacity(balance: number, paid: number, holds: { amount:number; state: SaleState }[]) {
  const storedFree = payoutCapacity(balance, 0, holds);
  if (!Number.isSafeInteger(paid) || paid < 0 || holds.some(h=>!Number.isSafeInteger(h.amount)||h.amount < 0)) return 0;
  const proven = holds.reduce((sum,h)=>h.state === "available" ? sum + h.amount : sum,0);
  if (!Number.isSafeInteger(proven)) return 0;
  // Historical gross credits cannot be silently treated as reconciled net earnings.
  // Every already-paid withdrawal counts conservatively against proven credits.
  return Math.min(storedFree, Math.max(0, proven - paid));
}
export const money = (n: unknown) => Math.round(Number(n) * 100);
export const holdPrefix = (store: string) => "academy:pro:hold:" + store + ":";
export function validateProductHold(row: { key: string; value: unknown }, storeId: string): ProductHold | null {
  if (!row.value || typeof row.value !== "object") return null;
  const h = row.value as ProductHold;
  if (h.storeId !== storeId || typeof h.itemId !== "string" || !h.itemId ||
      typeof h.orderId !== "string" || !h.orderId || row.key !== holdPrefix(storeId) + h.itemId ||
      !Number.isSafeInteger(h.gross) || h.gross <= 0 || !Number.isSafeInteger(h.fee) || h.fee < 0 || h.fee > h.gross ||
      !Number.isSafeInteger(h.until) || h.until <= 0 ||
      !["pending", "blocked", "released"].includes(h.status)) return null;
  return h;
}

export function courseCommissionState(c: { status: string; orderId: string | null; courseId: string | null; order: OrderCondition | null }, duplicate = false): keyof typeof saleLabels {
  // Do not merge or silently count conflicting historic rows.
  if (duplicate) return "reconciliation";
  if (c.order?.status === "Rembourse" || c.status === "refunded") return "refunded";
  if (c.status === "blocked" || c.order?.refunds.some(r => r.status !== "failed")) return "blocked";
  if (c.status === "available" || c.status.startsWith("pending:")) {
    if (!c.orderId || !c.courseId || c.order?.status !== "Paye") return "reconciliation";
    if (c.status === "available") return "available";
    return Number.isFinite(Date.parse(c.status.slice(8))) ? "pending" : "reconciliation";
  }
  return "historical";
}
