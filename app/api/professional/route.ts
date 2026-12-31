import { professionalVerification } from "@/lib/data/professionalKyc";
import {walletDestination} from "@/lib/data/walletPayout";
import {livePaymentsEnabled} from "@/lib/modules/payments/providerMode";
import {hasWallet} from "@/lib/data/professionalWorkspace";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/services/authSession";
import {
  withApiRoute,
  unauthorizedError,
  forbiddenError,
} from "@/lib/server/errors";
import { resolveMoneyConfig } from "@/lib/data/currency";
import { normalizeRole, requireAdmin } from "@/lib/server/requireAdmin";
import { payoutGuard } from "@/lib/modules/professional/payout";
import { recordedOrderPaymentMode } from "@/lib/modules/professional/financeReview";
import { professionalOwnsStore } from "@/lib/data/professional";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import {
  holdPrefix,
  allocation,
  money,
  saleState,
  courseCommissionState,
  type LedgerRow,
  type ProData,
} from "@/lib/modules/professional/ledger";
import { releaseDue } from "@/lib/modules/academy/revenue";
import { enforceRateLimit } from "@/lib/server/rateLimits";
const reply = (v: unknown) =>
  Response.json(v, { headers: { "Cache-Control": "private, no-store" } });
export const GET = withApiRoute(async (req) => {
  const params = new URL(req.url).searchParams;
  const actor = await getCurrentUser(req);
  const target = params.get("professional");
  if (target) {
    const admin = await requireAdmin(req);
    if (
      !admin ||
      !["superadmin", "root", "owner"].includes(normalizeRole(admin.role))
    )
      throw forbiddenError();
    if (target === "list") {
      const q = params.get("q")?.trim().slice(0, 80);
      const professionals = await prisma.user.findMany({
        where: {
          AND: [
            {
              OR: [
                { trainingCenters: { some: {} } },
                { stores: { some: {} } },
                { teachingCourses: { some: {} } },
              ],
            },
            q ? { name: { contains: q, mode: "insensitive" } } : {},
          ],
        },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: 100,
      });
      return reply({ professionals });
    }
  }
  const ownerId = target || actor?.id;
  if (!ownerId) throw unauthorizedError();
  const u = await prisma.user.findUnique({
    where: { id: ownerId },
    select: { id: true, name: true, email: true, kycStatus: true, isActive: true, accountStatus: true, accountType:true, kycSubmissions:{select:{applicantType:true,status:true},orderBy:{submittedAt:"desc"}} },
  });
  if (!u || (!target && (!u.isActive || u.accountStatus !== "active"))) throw unauthorizedError();
  await enforceRateLimit("academyProgress", req, u.id);
  const [stores, centers, courses, config] = await Promise.all([
    prisma.store.findMany({
      where: {
        OR: [
          { vendorId: u.id },
          ...(u.email.trim() ? [{vendorId:null,ownerEmail:{equals:u.email.trim(),mode:"insensitive" as const}}] : []),
        ],
      },
      select: { id: true, name: true, status: true, payoutInfo: {select:{method:true,providerName:true,accountNumber:true,updatedAt:true}} },
    }),
    prisma.trainingCenter.findMany({
      where: { ownerId: u.id },
      select: {
        id: true,
        status: true,
        centerName: true,
        storageQuotaGb: true,
        storageUsedBytes: true,
      },
    }),
    prisma.course.findMany({
      where: { instructorId: u.id },
      select: {
        id: true,
        title: true,
        isPublished: true,
        chapters: { select: { lessons: { select: { videoUrl: true } } } },
        enrollments: { select: { userId: true } },
      },
    }),
    prisma.siteContent.findFirst({ select: { fcfaRate: true } }),
  ]);
  if(!target&&!hasWallet(stores,centers,courses.length)){
    if(params.get("view")==="wallet")throw forbiddenError();
    return reply({name:u.name,kyc:professionalVerification(u,u.kycSubmissions).status==="approuve",rate:config?.fcfaRate,stores:[],centers:[],storage:{capacity:0,used:0,products:0,retained:0,files:0},counts:{product:0,course:0,students:0},rows:[],publications:[]});
  }
  const storeIds = stores.map((s) => s.id);
  const products = await prisma.product.findMany({
    where: {
      OR: [{ storeId: { in: storeIds } }, { vendorId: u.id, storeId: null }],
    },
    select: { id: true, title: true, isPublished: true },
  });
  const resourceIds = [...products, ...courses].map((x) => x.id);
  const balances = await Promise.all(
    stores.map((s) => payoutGuard(prisma, s.id)),
  );
  const holds = balances.flatMap((b) => b.holds);
  const heldByItem = new Map(holds.map((h) => [h.itemId, h]));
  const coursesSet = new Set(courses.map((c) => c.id)),
    productsSet = new Set(products.map((p) => p.id));
  if (!target) await releaseDue(u.id);
  const [orders, commissions, requests, inventory] = await Promise.all([
    prisma.marketplaceOrder.findMany({
      where: {
        status: { in: ["Paye", "Rembourse"] },
        OR: [
          { id: { in: holds.map((h) => h.orderId) } },
          { storeId: { in: storeIds } },
          { items: { some: { resourceId: { in: resourceIds } } } },
        ],
      },
      select: {
        id: true,
        status: true,
        storeId: true,
        buyerUserId: true,
        productTitle: true,
        orderNumber: true,
        amountUsd: true,
        platformCommissionUsd: true,
        createdAt: true,
        paidAt: true,
        currency: true,
        items: {
          orderBy: { id: "asc" },
          select: {
            id: true,
            resourceId: true,
            title: true,
            totalMinor: true,
            itemType: true,
            metadata: true,
          },
        },
        refunds: { select: { status: true } },
        payments: { select: { provider: true, status: true, gatewayResponse: true } },
      },
    }),
    prisma.instructorCommission.findMany({
      where: { instructorId: u.id },
      select: {
        id: true,
        orderId: true,
        courseId: true,
        courseTitle: true,
        status: true,
        createdAt: true,
        amountPaidUsd: true,
        platformFeeUsd: true,
        instructorEarningsUsd: true,
        order: {
          select: {
            buyerUserId: true,
            orderNumber: true,
            status: true,
            refunds: { select: { status: true } },
            payments: { select: { provider: true, status: true, gatewayResponse: true } },
          },
        },
      },
    }),
    prisma.payoutRequest.findMany({
      where: { storeId: { in: storeIds } },
      select: {
        id: true,
        amountUsd: true,
        requestedAt: true,
        storeId: true,
        status: true,
      },
    }),
    prisma.storageObject.findMany({
      where: {
        status: { not: "deleted" },
        OR: [
          {
            folder: "product-files",
            entityId: { in: products.map((p) => p.id) },
          },
          {
            folder: "course-media",
            entityId: { in: [...centers, ...courses].map((c) => c.id) },
          },
        ],
      },
      select: {
        entityId: true,
        folder: true,
        size: true,
        key: true,
        status: true,
      },
    }),
  ]);
  const rows: LedgerRow[] = [];
  const linkedCounts = new Map<string, number>();
  for (const c of commissions) {
    if (!c.orderId || !c.courseId) continue;
    const key = c.orderId + "/" + c.courseId;
    linkedCounts.set(key, (linkedCounts.get(key) || 0) + 1);
  }
  const aliases = new Map<string, string>();
  const customer = (id: string | null) => {
    if (!id) return undefined;
    if (!aliases.has(id)) aliases.set(id, "Client " + (aliases.size + 1));
    return aliases.get(id);
  };
  for (const o of orders) {
    const ref = o.orderNumber,
      at = (o.paidAt || o.createdAt).toISOString();
    const fees = allocation(
      o.items.map((i) => i.totalMinor),
      money(o.platformCommissionUsd),
    );
    if(o.currency!=="USD")continue; // Never present native XOF/other amounts as dollars.
    const paymentMode=recordedOrderPaymentMode(o.payments);
    const isRefund = o.status === "Rembourse";
    const refundPending=o.refunds.some(r=>r.status!=="failed");
    if (!o.items.length && o.storeId && storeIds.includes(o.storeId)) {
      const gross = money(o.amountUsd),
        fee = money(o.platformCommissionUsd);
      rows.push({
        id: o.id,
        ref,
        at,
        kind: "product",
        title: o.productTitle,
        gross,
        fee,
        net: gross - fee,
        customer: customer(o.buyerUserId),
        nature: isRefund ? "refund" : "sale",
        paymentMode,
        state: isRefund ? "refunded" : refundPending ? "blocked" : "historical",
        store: o.storeId,
      });
    }
    o.items.forEach((i, index) => {
      if (!i.resourceId) return;
      const hold = heldByItem.get(i.id);
      const m = (i.metadata || {}) as {
        storeId?: string;
        instructorId?: string;
        vendorId?:string;
        professionalFeeMinor?: number;
      };
      const kind = i.itemType;
      if (kind === "course") {
        if (
          linkedCounts.has(o.id + "/" + i.resourceId) ||
          !coursesSet.has(i.resourceId) ||
          (m.instructorId && m.instructorId !== u.id)
        )
          return;
      } else if (kind === "product") {
        // Prefer the immutable recorded order/item owner over the current resource owner.
        // Mixed historical baskets without per-item seller evidence are not attributed by first-store fallback.
        if(!hold){
          if(m.storeId){if(!storeIds.includes(m.storeId))return;}
          else if(m.vendorId){if(m.vendorId!==u.id)return;}
          else if(o.storeId){if(!storeIds.includes(o.storeId)||o.items.length!==1&&!productsSet.has(i.resourceId))return;}
          else if(!productsSet.has(i.resourceId))return;
        }
      } else return;
      const fee = hold?.fee ?? m.professionalFeeMinor ?? fees[index];
      const valid = Number.isSafeInteger(fee)&&fee>=0&&fee<=i.totalMinor;
      const state = !valid ? "reconciliation" : hold
        ? saleState(hold, o)
        : isRefund
          ? "refunded"
          : refundPending ? "blocked" : "historical";
      rows.push({
        id: i.id,
        ref,
        at,
        title: i.title,resourceId:i.resourceId,
        gross: i.totalMinor,
        fee,
        net: i.totalMinor - fee,
        kind,
        customer: customer(o.buyerUserId),
        state,
        until: hold?.until,
        nature: isRefund ? "refund" : "sale",
        paymentMode,
        store: hold?.storeId || m.storeId,
      });
    });
  }
  for (const c of commissions) {
    const until = Date.parse(c.status.slice(8));
    const duplicate = !!c.orderId && !!c.courseId && (linkedCounts.get(c.orderId + "/" + c.courseId) || 0) > 1;
    const gross = money(c.amountPaidUsd), fee = money(c.platformFeeUsd), net = money(c.instructorEarningsUsd);
    const mismatch = ![gross, fee, net].every(Number.isSafeInteger) || gross < 0 || fee < 0 || net < 0 || gross !== fee + net;
    const state = courseCommissionState(c, duplicate || mismatch);
    rows.push({
      id: c.id,
      ref: c.order?.orderNumber || c.id,
      kind: "course",
      title: c.courseTitle,
      state,
      nature: state === "refunded" ? "refund" : "sale",
      paymentMode: recordedOrderPaymentMode(c.order?.payments||[]),
      gross, fee, net,
      at: c.createdAt.toISOString(),
      customer: customer(c.order?.buyerUserId || null),
      until: Number.isFinite(until) ? until : undefined,
    });
  }
  for (const p of requests)
    rows.push({
      id: p.id,
      ref: p.id,
      title: "Retrait boutique",
      at: p.requestedAt.toISOString(),
      kind: "product",
      state:
        p.status === "En_attente"
          ? "pending"
          : p.status === "Paye"
            ? "paid"
            : "rejected",
      nature: "payout",
      gross: 0,
      fee: 0,
      net: money(p.amountUsd),
    });
  const archived = new Set(
    courses
      .filter((c) => !c.isPublished && c.enrollments.length)
      .flatMap((c) =>
        c.chapters.flatMap((ch) => ch.lessons.map((l) => l.videoUrl)),
      ),
  );
  const response: ProData = {
    publications: [
      ...products
        .filter((p) => p.isPublished)
        .map(({ id, title }) => ({ id, title, kind: "Produit" })),
      ...courses
        .filter((c) => c.isPublished)
        .map(({ id, title }) => ({ id, title, kind: "Formation" })),
    ],
    name: u.name,
    kyc: professionalVerification(u,u.kycSubmissions).status==="approuve",
    rate: resolveMoneyConfig(config).rate,
    withdrawalsEnabled: livePaymentsEnabled(),
    stores: stores.map((s, i) => ({ id:s.id,name:s.name,status:s.status, available: balances[i].available, reconciliationRequired: balances[i].reconciliationRequired, historicalExcluded: balances[i].historicalExcluded, ...(!target&&params.get("view")==="wallet"?{destination:walletDestination(s.payoutInfo)}:{}) })),
    centers: centers.map((c) => ({
      id: c.id,
      name: c.centerName,
      status: c.status,
    })),
    counts: {
      product: products.length,
      course: courses.length,
      students: new Set(
        courses.flatMap((c) => c.enrollments.map((e) => e.userId)),
      ).size,
    },
    storage: {
      capacity: centers.reduce((n, c) => n + c.storageQuotaGb * 1024 ** 3, 0),
      used: centers.reduce((n, c) => n + Number(c.storageUsedBytes), 0),
      products: inventory
        .filter((x) => x.folder === "product-files")
        .reduce((n, x) => n + x.size, 0),
      retained: inventory
        .filter((x) => archived.has(x.key))
        .reduce((n, x) => n + x.size, 0),
      files: inventory.length,
    },
    rows: rows.sort((a, b) => b.at.localeCompare(a.at)),
  };
  return reply(response);
});

const mutation = z.object({
  action: z.enum(["blocked", "released", "store", "center"]),
  id: z.string().uuid(),
  store: z.string().uuid().optional(),
  reason: z.string().trim().min(4).max(500),
});
export const POST = withApiRoute(async (req) => {
  const admin = await requireAdmin(req);
  if (
    !admin ||
    !["superadmin", "root", "owner"].includes(normalizeRole(admin.role)) ||
    !req.headers.get("content-type")?.includes("application/json")
  )
    throw forbiddenError();
  await enforceRateLimit("academyProgress", req, admin.id);
  const parsed = mutation.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ error: "Données non valides." }, { status: 400 });
  const { action, id, store } = parsed.data;
  await prisma.$transaction(async (tx) => {
    let before = "active";
    if (action === "center") {
      const a = await tx.trainingCenter.updateMany({
        where: { id, status: "active" },
        data: { status: "banned" },
      });
      if (!a.count) throw forbiddenError();
    } else if (action === "store") {
      const a = await tx.store.updateMany({
        where: { id, status: "active" },
        data: { status: "suspended" },
      });
      if (!a.count) throw forbiddenError();
    } else {
      if (!store) throw forbiddenError();
      const { holds, reconciliationRequired } = await payoutGuard(tx, store, true);
      if (reconciliationRequired) throw forbiddenError("Retenue non rapprochée. Contrôle administratif requis.");
      const owner = await tx.store.findUnique({
        where: { id: store },
        select: { ownerEmail: true, vendorId: true },
      });
      if (
        !owner ||
        professionalOwnsStore(owner,admin)
      )
        throw forbiddenError();
      const hold = holds.find((h) => h.itemId === id && h.storeId === store);
      if (!hold || hold.status === action) throw forbiddenError();
      const order = await tx.marketplaceOrder.findUnique({
        where: { id: hold.orderId },
        select: { status: true, refunds: { select: { status: true } } },
      });
      if (
        !order ||
        order.status !== "Paye" ||
        order.refunds.some((r) => r.status !== "failed")
      )
        throw forbiddenError();
      before = hold.status;
      await tx.platformConfig.update({
        where: { key: holdPrefix(store) + id },
        data: { value: { ...hold, status: action } },
      });
    }
    await tx.platformConfig.create({
      data: {
        key: "academy:audit:pro:" + randomUUID(),
        value: {
          ...parsed.data,
          before,
          actor: admin.id,
          at: new Date().toISOString(),
        },
      },
    });
  });
  return reply({ ok: true });
});
