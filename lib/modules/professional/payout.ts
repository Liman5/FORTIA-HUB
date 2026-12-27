import type { Prisma } from "@prisma/client";
import {
  holdPrefix,
  money,
  payoutCapacity,
  provenPayoutCapacity,
  saleState,
  validateProductHold,
  type ProductHold,
} from "./ledger";
import { WriteError } from "@/lib/server/writeAuthorization";
import { recordedPaymentMode, livePaymentsEnabled } from "@/lib/modules/payments/providerMode";
export async function payoutGuard(
  db: Prisma.TransactionClient,
  storeId: string,
  lock = false,
) {
  if (lock)
    await db.$queryRaw`SELECT id FROM stores WHERE CAST(id AS text) = ${storeId} FOR UPDATE`;
  const [s, requests, paid, rows] = await Promise.all([
    db.store.findUnique({
      where: { id: storeId },
      select: { status: true, totalRevenueUsd: true },
    }),
    db.payoutRequest.aggregate({
      where: { storeId, status: "En_attente" },
      _sum: { amountUsd: true },
    }),
    db.payoutRequest.aggregate({
      where: { storeId, status: "Paye" },
      _sum: { amountUsd: true },
    }),
    db.platformConfig.findMany({
      where: { key: { startsWith: holdPrefix(storeId) } },
      select: { key: true, value: true },
    }),
  ]);
  if (!s) throw new WriteError(404, "Boutique introuvable.");
  const holds = rows.map((x) => validateProductHold(x, storeId)).filter((h): h is ProductHold => h !== null);
  const orders = holds.length
    ? await db.marketplaceOrder.findMany({
        where: { id: { in: holds.map((h) => h.orderId) } },
        select: {
          id: true,
          status: true,
          currency: true,
          totalMinor:true, buyerUserId:true,
          payments:{select:{status:true,provider:true,providerRef:true,userId:true,currency:true,amountMinor:true,gatewayResponse:true}},
          items: { select: { id: true, itemType: true, totalMinor: true, metadata: true } },
          refunds: { select: { status: true } },
        },
      })
    : [];
  const map = new Map(orders.map((o) => [o.id, o]));
  // Fail closed if a hold is malformed or does not correspond to its recorded USD product item.
  const verifiedHolds=holds.filter(h => {
    const order = map.get(h.orderId);
    const item = order?.items.find(i => i.id === h.itemId);
    const meta = item?.metadata as {storeId?: string; professionalFeeMinor?: number} | undefined;
    // Existing unclassified/test credits remain excluded even after the environment switches to live.
    const hasLiveProof=order?.payments?.some(p=>!!order.buyerUserId&&p.userId===order.buyerUserId&&!!p.providerRef&&["Valide","Rembourse"].includes(p.status)&&p.currency==="USD"&&p.amountMinor===order.totalMinor&&p.amountMinor>0&&recordedPaymentMode(p)==="live");
    return !!order && !!hasLiveProof && order.currency === "USD" && !!item && item.itemType === "product" &&
      item.totalMinor === h.gross && meta?.storeId === storeId &&
      (meta.professionalFeeMinor === undefined || meta.professionalFeeMinor === h.fee);
  });
  const reconciliationRequired=verifiedHolds.length!==rows.length;
  const current = verifiedHolds.map((h) => ({
    state: saleState(h, map.get(h.orderId)),
    amount: h.gross - h.fee,
  }));
  const outstanding = money(requests._sum.amountUsd || 0);
  const storedFree = payoutCapacity(money(s.totalRevenueUsd), 0, current);
  const free = reconciliationRequired ? 0 : provenPayoutCapacity(money(s.totalRevenueUsd), money(paid._sum.amountUsd || 0), current);
  const historicalExcluded = Math.max(0, storedFree - free);
  return {
    free,
    available: livePaymentsEnabled() && s.status === "active" ? Math.max(0, free - outstanding) : 0,
    outstanding,
    active: s.status === "active",
    reconciliationRequired,
    historicalExcluded,
    holds:verifiedHolds,
  };
}
