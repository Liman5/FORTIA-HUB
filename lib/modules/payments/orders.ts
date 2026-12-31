function orderConfirmationTitle(mode: NoticeMode): string {
  return mode === "sandbox" ? "Commande de test confirmée" : mode === "free" ? "Accès gratuit confirmé" : mode === "live" ? "Paiement confirmé" : "Commande enregistrée";
}

import {sendOrderConfirmationNotices,type NoticeMode} from "@/lib/server/transactionalEmail";
// ============================================================
// FORTIA HUB — COMMANDES (Phase 2)
// ------------------------------------------------------------
// • Prix calculés exclusivement côté serveur (pricing.ts).
// • Une commande GRATUITE (total 0) est réglée immédiatement.
// • Une commande payante reste En_attente_API jusqu'au webhook vérifié.
// ============================================================

import {allocation,holdPrefix,money} from "@/lib/modules/professional/ledger";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { internalSandboxRuntimeAllowed } from "./internalSandbox";
import { assertPilotItems } from "./pilotAccess";
import { prisma } from "@/lib/prisma";
import {
  computeCommissionUsd,
  resolveCommissionRule,
  type SaleScope,
} from "@/lib/server/commissions";
import { effectiveEntitlement, grantEntitlement, type EntitlementDb } from "./entitlements";
import { fromMinorUnits, strictCurrency } from "./money";
import { recordedPaymentMode } from "./providerMode";
import { resolveOrderItems } from "./pricing";
import { notifyUser } from "@/lib/services/notifyUser";
import { activateSubscriptionForOrder } from "./subscriptions";
import {
  PaymentError,
  type BuyerInfo,
  type CreateOrderItemInput,
  type ResolvedOrderItem,
} from "./types";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function saleScopeFor(items: ResolvedOrderItem[]): SaleScope {
  if (items.some((item) => item.type === "course")) return "course";
  if (items.some((item) => item.type === "service")) return "service";
  if (items.some((item) => item.type === "storage")) return "storage";
  return "digital_product";
}

export interface CreateOrderInput {
  buyer: BuyerInfo;
  items: CreateOrderItemInput[];
  internalSandbox?: boolean;
}

export interface CreateOrderResult {
  orderId: string;
  orderNumber: string;
  status: "pending" | "paid";
  totalMinor: number;
  currency: string;
  requiresPayment: boolean;
}

/** Crée une commande (prix serveur) et la règle immédiatement si gratuite. */
export async function createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
  const buyer = input.buyer;
  if (!buyer?.userId) {
    throw new PaymentError(401, "AUTH_REQUIRED", "Connectez-vous pour finaliser la commande.");
  }
  if (!buyer.email) {
    throw new PaymentError(400, "EMAIL_REQUIRED", "Adresse e-mail du client requise.");
  }

  const pricing = await resolveOrderItems(input.items);
  if(input.internalSandbox)await assertPilotItems(prisma,buyer.userId,pricing.items);
  const resources=pricing.items.flatMap(i=>(i.type==="course"||i.type==="product")&&i.resourceId?[{resourceType:i.type,resourceId:i.resourceId}]:[]);
  if(resources.length){
   const grants=await prisma.entitlement.findMany({where:{userId:buyer.userId,OR:resources}});
   const existing=await prisma.courseEnrollment.findFirst({where:{userId:buyer.userId,courseId:{in:resources.filter(i=>i.resourceType==="course"&&!grants.some(g=>g.resourceType==="course"&&g.resourceId===i.resourceId)).map(i=>i.resourceId)}}});
   if(existing||(await Promise.all(grants.map(g=>effectiveEntitlement(g,prisma)))).some(Boolean)||new Set(resources.map(i=>i.resourceType+i.resourceId)).size!==resources.length)throw new PaymentError(409,"ALREADY_OWNED","Article en double ou déjà dans votre bibliothèque.");
  }

  // Achat de stockage ou frais de centre : le centre doit appartenir à l'acheteur.
  for (const item of pricing.items) {
    const metadata = item.metadata as { centerId?: string; planCode?: string };
    const isStorage = item.type === "storage";
    const isCenterFee = item.type === "feature" && metadata?.planCode === "center_fee";
    if (!isStorage && !isCenterFee) continue;
    const centerId = String(metadata?.centerId || "");
    if (!UUID_PATTERN.test(centerId)) {
      throw new PaymentError(
        400,
        "CENTER_REQUIRED",
        isCenterFee
          ? "Centre de formation requis pour ces frais."
          : "Centre de formation requis pour ce stockage."
      );
    }
    const center = await prisma.trainingCenter.findUnique({
      where: { id: centerId },
      select: { ownerId: true },
    });
    if (!center || center.ownerId !== buyer.userId) {
      throw new PaymentError(403, "CENTER_FORBIDDEN", "Ce centre de formation ne vous appartient pas.");
    }
  }

  // Devis du chat : chaque devis doit appartenir à l'acheteur et être payable.
  const quoteIds = pricing.items
    .map((item) => String((item.metadata as { quoteId?: string })?.quoteId || ""))
    .filter(Boolean);
  for (const quoteId of quoteIds) {
    const quote = await prisma.chatQuote.findUnique({
      where: { id: quoteId },
      select: { buyerId: true, status: true },
    });
    if (!quote || quote.buyerId !== buyer.userId) {
      throw new PaymentError(403, "QUOTE_FORBIDDEN", "Ce devis ne vous appartient pas.");
    }
    if (quote.status !== "pending") {
      throw new PaymentError(409, "QUOTE_STATE", "Ce devis n'est plus payable.");
    }
  }


  const amountUsd = fromMinorUnits(pricing.subtotalMinor, pricing.currency);
  // Freeze the actual fee on each item. A fixed rule applies once per scope of a basket.
  const itemFees=pricing.items.map(()=>0);
  const scopes=pricing.items.map(i=>saleScopeFor([i]));
  if (pricing.currency === "USD") await Promise.all([...new Set(scopes)].map(async scope=>{
    const rule=await resolveCommissionRule(scope);
    const index=scopes.flatMap((s,i)=>s===scope?[i]:[]);
    const totals=index.map(i=>pricing.items[i].totalMinor);
    const group=fromMinorUnits(totals.reduce((a,b)=>a+b,0),pricing.currency);
    const fees=allocation(totals,money(computeCommissionUsd(group,rule).commissionUsd));
    index.forEach((position,i)=>{itemFees[position]=fees[i]});
  }));
  const totalFee=itemFees.reduce((a,b)=>a+b,0);
  // XOF/other currency quote amounts are not USD cents; keep the existing currency-specific
  // order behavior and never present it as a reconciled USD professional credit.
  const commission=pricing.currency === "USD"
    ? {commissionUsd:totalFee/100,vendorUsd:(money(amountUsd)-totalFee)/100}
    : computeCommissionUsd(amountUsd, await resolveCommissionRule(saleScopeFor(pricing.items)));

  const firstProduct = pricing.items.find((item) => item.type === "product");
  const firstCourse = pricing.items.find((item) => item.type === "course");
  const storeId = String((firstProduct?.metadata as { storeId?: string })?.storeId || "");
  let storeName = "FORTIA HUB";
  if (UUID_PATTERN.test(storeId)) {
    const store = await prisma.store.findUnique({
      where: { id: storeId },
      select: { name: true, isOpen: true,status:true },
    });
    storeName = store?.name || "FORTIA HUB";
    // Boutique en pause : la vitrine reste visible mais aucun achat n'est accepté.
    if (!store||store.isOpen===false||store.status!=="active") {
      throw new PaymentError(
        409,
        "STORE_CLOSED",
        "Cette boutique est temporairement en pause et n'accepte pas de nouvelles commandes."
      );
    }
  }

  const stores=[...new Set(pricing.items.filter(i=>i.type==="product"&&i.metadata.storeId).map(i=>String(i.metadata.storeId)))];
  if(stores.length>1&&await prisma.store.count({where:{id:{in:stores},status:"active",isOpen:true}})!==stores.length)throw new PaymentError(409,"STORE_CLOSED","Une boutique est indisponible.");
  const orderNumber = `ORD-${Date.now().toString(36).toUpperCase()}-${randomUUID()
    .slice(0, 4)
    .toUpperCase()}`;

  const writeOrder = (db:Prisma.TransactionClient) => db.marketplaceOrder.create({
    data: {
      orderNumber,
      buyerName: buyer.name || "Client FORTIA",
      buyerEmail: buyer.email.toLowerCase(),
      buyerPhone: buyer.phone || "",
      buyerUserId: buyer.userId,
      storeId: UUID_PATTERN.test(storeId) ? storeId : undefined,
      storeName,
      productId: firstProduct?.resourceId || undefined,
      productTitle:
        firstProduct?.title || firstCourse?.title || pricing.items[0]?.title || "Commande",
      amountUsd,
      platformCommissionUsd: commission.commissionUsd,
      vendorEarningsUsd: commission.vendorUsd,
      paymentGateway: input.internalSandbox ? "sandbox" : "",
      transactionRef: "",
      status: "En_attente_API",
      currency: pricing.currency,
      subtotalMinor: pricing.subtotalMinor,
      totalMinor: pricing.subtotalMinor,
      items: {
        create: pricing.items.map((item,index) => ({
          itemType: item.type,
          resourceId: item.resourceId,
          title: item.title,
          unitPriceMinor: item.unitPriceMinor,
          quantity: item.quantity,
          totalMinor: item.totalMinor,
          metadata: {...item.metadata, ...(pricing.currency === "USD" ? {professionalFeeMinor:itemFees[index]} : {})} as never,
        })),
      },
    },
    select: { id: true, orderNumber: true, status: true, totalMinor:true,currency:true },
  });
  const order = input.internalSandbox ? await prisma.$transaction(async tx=>{
    // All pilot checkouts for this buyer are serialized until a durable order
    // is recorded. Retrying an unchanged pending basket resumes that order.
    await assertPilotItems(tx,buyer.userId,pricing.items,true);
    await tx.$queryRaw`SELECT id FROM users WHERE id::text=${buyer.userId} FOR UPDATE`;
    const grants=await tx.entitlement.findMany({where:{userId:buyer.userId,OR:resources}});
    const owned=await tx.courseEnrollment.findFirst({where:{userId:buyer.userId,courseId:{in:resources.filter(i=>i.resourceType==="course"&&!grants.some(g=>g.resourceType==="course"&&g.resourceId===i.resourceId)).map(i=>i.resourceId)}}});
    if(owned||(await Promise.all(grants.map(g=>effectiveEntitlement(g,tx)))).some(Boolean))throw new PaymentError(409,"ALREADY_OWNED","Article déjà dans votre bibliothèque.");
    const existing=await tx.marketplaceOrder.findMany({where:{buyerUserId:buyer.userId,paymentGateway:"sandbox",status:{in:["En_attente_API","Echoue","Paye"]},items:{some:{OR:resources.map(x=>({itemType:x.resourceType,resourceId:x.resourceId}))}}},include:{items:true},take:2});
    if(existing.length){
      const prev=existing[0], same=existing.length===1&&prev.items.length===resources.length&&prev.items.every(i=>resources.some(r=>r.resourceType===i.itemType&&r.resourceId===i.resourceId));
      if(same&&prev.totalMinor===pricing.subtotalMinor&&prev.currency===pricing.currency&&prev.status!=="Paye")return prev;
      throw new PaymentError(409,"PILOT_EXISTING_ORDER","Une commande de test existe déjà pour un article. Consultez vos paiements.");
    }
    return writeOrder(tx);
  }):await writeOrder(prisma);

  if (quoteIds.length > 0) {
    await prisma.chatQuote.updateMany({
      where: { id: { in: quoteIds }, status: "pending" },
      data: { status: "ordered", orderId: order.id },
    });
  }

  if (pricing.subtotalMinor === 0) {
    await settleFreeOrder(order.id, buyer.userId, pricing.currency);
    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      status: "paid",
      totalMinor: 0,
      currency: pricing.currency,
      requiresPayment: false,
    };
  }

  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    status: "pending",
    totalMinor: pricing.subtotalMinor,
    currency: pricing.currency,
    requiresPayment: true,
  };
}

/** Commande gratuite : paiement « free » + droits immédiats. */
async function settleFreeOrder(orderId: string, userId: string, currency: string) {
  const existing = await prisma.paymentTransaction.findFirst({
    where: { orderId, provider: "free" },
    select: { id: true },
  });
  if (!existing) {
    await prisma.paymentTransaction.create({
      data: {
        orderId,
        userId,
        provider: "free",
        transactionRef: `PAY-${randomUUID()}`,
        amountUsd: 0,
        amountMinor: 0,
        currency,
        status: "Valide",
        confirmedAt: new Date(),
        gatewayResponse: { free: true } as never,
      },
    });
  }
  await markOrderPaid(orderId, { provider: "free" });
}

/** Passe la commande à « Paye » (une seule fois) puis accorde les droits. */
export async function markOrderPaid(
  orderId: string,
  options: { paymentId?: string; provider?: string; eventId?: string } = {}
) {
  const order = await prisma.marketplaceOrder.findUnique({
    where: { id: orderId },
    include: { items: true },
  });
  if (!order) {
    throw new PaymentError(404, "ORDER_NOT_FOUND", "Commande introuvable.");
  }
  if (!order.buyerUserId) {
    throw new PaymentError(409, "ORDER_WITHOUT_USER", "Commande sans compte membre.");
  }
  if (order.status === "Annule" || order.status === "Rembourse") {
    throw new PaymentError(409, "ORDER_CLOSED", "Cette commande est clôturée.");
  }

  let justPaid = false;
  let emailMode:NoticeMode="unclassified";
  let pilotConfirmation=false;
  await prisma.$transaction(async (tx) => {
    // Re-read after locking the order, including already-paid replays. A replay cannot
    // race a refund completion, add a second legacy storage grant, or restore revoked access.
    // Same deterministic store -> order ordering as refunds and payout checks.
    if(options.provider==="sandbox"&&process.env.NODE_ENV==="production"&&!await internalSandboxRuntimeAllowed(order.buyerUserId,tx,true))
      throw new PaymentError(403,"PILOT_ACCESS","Pilote de paiement arrêté.");
    const creditStores=[...new Set([order.storeId,...order.items.map(i=>(i.metadata as {storeId?:string}|null)?.storeId)].filter((id):id is string=>!!id))].sort();
    for(const storeId of creditStores)await tx.$queryRaw`SELECT id FROM stores WHERE CAST(id AS text) = ${storeId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM marketplace_orders WHERE CAST(id AS text) = ${orderId} FOR UPDATE`;
    const current = await tx.marketplaceOrder.findUnique({where:{id:orderId},select:{status:true}});
    if (!current || current.status === "Annule" || current.status === "Rembourse")
      throw new PaymentError(409,"ORDER_CLOSED","Cette commande est clôturée.");
    let transitioned = current.status === "Paye";

    if (current.status !== "Paye") {
      let realCredit=false;
      if(order.totalMinor>0){
        const payment=options.paymentId?await tx.paymentTransaction.findUnique({where:{id:options.paymentId},select:{orderId:true,userId:true,status:true,amountMinor:true,currency:true,provider:true,gatewayResponse:true}}):null;
        if(!payment||payment.orderId!==order.id||payment.userId!==order.buyerUserId||payment.status!=="Valide"||payment.amountMinor!==order.totalMinor||!strictCurrency(payment.currency)||strictCurrency(payment.currency)!==strictCurrency(order.currency)||payment.provider!==options.provider)throw new PaymentError(409,"UNVERIFIED_PAYMENT","Preuve du paiement de cette commande absente ou incohérente.");
        emailMode=recordedPaymentMode(payment);
        pilotConfirmation=payment.provider==="sandbox"&&(payment.gatewayResponse as {internalPilot?:unknown}|null)?.internalPilot===true;
        realCredit=emailMode==="live";
      }else if(order.totalMinor!==0 || options.provider!=="free")throw new PaymentError(409,"UNVERIFIED_PAYMENT","Commande gratuite non vérifiée.");
      else emailMode="free";
      const updated = await tx.marketplaceOrder.updateMany({
        // Une commande marquée « Echoue » peut être régularisée par un succès
        // fournisseur vérifié arrivé après coup (nouveau routage SasPay).
        where: { id: orderId, status: { in: ["En_attente_API", "Echoue"] } },
        data: {
          status: "Paye",
          paidAt: new Date(),
          paymentGateway: options.provider || order.paymentGateway,
        },
      });

      if (updated.count === 1) {
        justPaid=true;

        transitioned=true;
        const eligible=order.items.some(i=>["course","product"].includes(i.itemType)&&i.totalMinor>0);
        const config=eligible?await tx.platformConfig.findUnique({where:{key:"academy:settings"}}):null;
        const hours=Number((config?.value as {hours?:number})?.hours??24);
        const until=Date.now()+(Number.isFinite(hours)&&hours>=1?hours:24)*3600000;
        const legacyFees=allocation(order.items.map(i=>i.totalMinor),money(order.platformCommissionUsd));
        for(const [index,item] of order.items.entries()){
          if(!item.resourceId)continue;
          const meta=(item.metadata||{}) as {storeId?:string;instructorId?:string;centerId?:string;professionalFeeMinor?:number};
          const fee=meta.professionalFeeMinor??legacyFees[index];
          if (order.currency === "USD" && (!Number.isSafeInteger(fee) || fee < 0 || fee > item.totalMinor))
            throw new PaymentError(409,"PRO_FEE_INVALID","Commission à rapprocher avant confirmation.");
          if(realCredit&&item.itemType==="course"&&order.currency==="USD"&&item.totalMinor>0&&meta.instructorId){
            await tx.instructorCommission.create({data:{instructorId:meta.instructorId,centerId:meta.centerId||null,orderId,courseId:item.resourceId,courseTitle:item.title,amountPaidUsd:item.totalMinor/100,platformFeeUsd:fee/100,instructorEarningsUsd:(item.totalMinor-fee)/100,status:"pending:"+new Date(until).toISOString()}});
          }
          if(item.itemType!=="product")continue;
          if(!pilotConfirmation)await tx.product.update({where:{id:item.resourceId},data:{salesCount:{increment:item.quantity}}});
          if(realCredit&&meta.storeId&&order.currency==="USD"){
            await tx.store.update({where:{id:meta.storeId},data:{salesCount:{increment:1},totalRevenueUsd:{increment:(item.totalMinor-fee)/100}}});
            if(item.totalMinor>0)await tx.platformConfig.create({data:{key:holdPrefix(meta.storeId)+item.id,value:{storeId:meta.storeId,orderId,itemId:item.id,gross:item.totalMinor,fee,until,status:"pending"}}});
          }
        }
      } else {
        const fresh = await tx.marketplaceOrder.findUnique({
          where: { id: orderId },
          select: { status: true },
        });
        if (fresh?.status !== "Paye") {
          throw new PaymentError(409, "ORDER_STATE", "La commande n'est pas dans un état payable.");
        }
        transitioned = true;
      }
    }

    // Droits accordés dans la MÊME transaction que la confirmation :
    // un paiement « Paye » ne peut plus exister sans ses entitlements.
    if (transitioned) {
      const proof=options.paymentId?await tx.paymentTransaction.findUnique({where:{id:options.paymentId},select:{provider:true,gatewayResponse:true,userId:true,orderId:true,status:true}}):null;
      const internalPilot=!!proof&&proof.provider==="sandbox"&&proof.orderId===order.id&&proof.userId===order.buyerUserId&&proof.status==="Valide"&&(proof.gatewayResponse as {internalPilot?:unknown}|null)?.internalPilot===true;
      if(internalPilot&&!await internalSandboxRuntimeAllowed(order.buyerUserId,tx,true))throw new PaymentError(403,"PILOT_ACCESS","Pilote de paiement arrêté.");
      await grantOrderEntitlements(order.id, order.buyerUserId!, options.paymentId, order.items, tx,!justPaid,internalPilot);
      if(justPaid&&internalPilot){
        const recipients=[...new Set([order.buyerUserId!,...order.items.map(i=>{const m=(i.metadata||{}) as {instructorId?:string;vendorId?:string};return m.instructorId||m.vendorId||""}).filter(Boolean)])];
        await tx.notification.createMany({data:recipients.map(userId=>({userId,title:"Paiement de test confirmé",message:"Commande "+order.orderNumber+" — aucun débit ni versement réel.",type:"info",linkTab:"member",isGlobal:false,isRead:false}))});
      }

      // Devis du chat réglé : il devient « payé » (le bandeau d'accès au
      // contenu s'affiche alors dans la conversation).
      const paidQuoteIds = order.items
        .map((item) => String((item.metadata as { quoteId?: string })?.quoteId || ""))
        .filter(Boolean);
      if (paidQuoteIds.length > 0) {
        await tx.chatQuote.updateMany({
          where: { id: { in: paidQuoteIds } },
          data: { status: "paid", paidAt: new Date() },
        });
      }

    }
  });

  // Notifications (best-effort) : acheteur + vendeurs/formateurs des devis réglés.
  if (justPaid&&!pilotConfirmation) {
    try {
      await notifyUser(order.buyerUserId!, {
        title: orderConfirmationTitle(emailMode),
        message: `${order.productTitle || "Votre commande"} — votre accès est actif sur FORTIA HUB.`,
        type: "success",
        linkTab: "member",
      });
      for (const item of order.items) {
        const metadata = (item.metadata || {}) as Record<string, unknown>;
        if (!metadata.quoteId) continue;
        const sellerId = String(metadata.sellerId || "");
        if (!sellerId) continue;
        const conversationId = String(metadata.conversationId || "");
        await notifyUser(sellerId, {
          title: "Devis payé 💰",
          message: `${item.title} — le client a réglé la facture dans le chat.`,
          type: "success",
          linkTab: conversationId ? `messages:${conversationId}` : "vendor",
        });
      }
    } catch {
      // Une notification ne doit jamais bloquer la confirmation du paiement.
    }
  }

  if(justPaid&&!pilotConfirmation){try{await sendOrderConfirmationNotices(orderId,emailMode);}catch{/* Notification failure never invalidates a confirmed order. */}}
  return prisma.marketplaceOrder.findUnique({ where: { id: orderId } });
}

/** Accorde les droits de chaque article (idempotent, transactionnel). */
async function grantOrderEntitlements(
  orderId: string,
  userId: string,
  paymentId: string | undefined,
  items: Array<{
    itemType: string;
    resourceId: string | null;
    title: string;
    totalMinor: number;
    quantity: number;
    metadata: unknown;
  }>,
  db: EntitlementDb, replay=false,internalPilot=false
) {
  for (const item of items) {
    const metadata = (item.metadata || {}) as Record<string, unknown>;

    // Frais d'ouverture d'un centre : activation du centre, pas un simple droit.
    if (item.itemType === "feature" && metadata.planCode === "center_fee") {
      const centerId = String(metadata.centerId || "");
      if (!UUID_PATTERN.test(centerId)) continue;
      const alreadyGranted = await db.entitlement.findFirst({
        where: { orderId, resourceType: "feature", resourceId: `center_fee:${centerId}` },
        select: { id: true },
      });
      if (!alreadyGranted) {
        await grantEntitlement(
          {
            userId,
            resourceType: "feature",
            resourceId: `center_fee:${centerId}`,
            source: "order",
            orderId,
            paymentId: paymentId || null,
            metadata: { ...metadata, centerId },
          },
          db
        );
      }
      // Preserve settlement of historical purchases without lifting moderation
      // or treating payment as a verification. Only the actual owner receives this paid flag.
      await db.trainingCenter.updateMany({where:{id:centerId,ownerId:userId,feePaid:false},data:{feePaid:true}});
      continue;
    }

    if (
      item.itemType === "course" ||
      item.itemType === "product" ||
      item.itemType === "service" ||
      item.itemType === "feature"
    ) {
      if (!item.resourceId) continue;
      // Repair a missing grant on replay, but never reactivate a revoked or expired one.
      if(replay && (item.itemType==="course"||item.itemType==="product") && await db.entitlement.findUnique({
       where:{userId_resourceType_resourceId:{userId,resourceType:item.itemType,resourceId:item.resourceId}},select:{id:true}
      }))continue;
      if(item.itemType==="course"&&!internalPilot){
       await db.courseEnrollment.upsert({where:{userId_courseId:{userId,courseId:item.resourceId}},create:{userId,courseId:item.resourceId},update:{}})
      }
      await grantEntitlement(
        {
          userId,
          resourceType: item.itemType,
          resourceId: item.resourceId,
          source: internalPilot ? "internal_sandbox" : "order",
          orderId,
          paymentId: paymentId || null,
          metadata:internalPilot?{...metadata,internalPilot:true}:metadata,
        },
        db
      );
      continue;
    }

    if (item.itemType === "storage") {
      const centerId = String(metadata.centerId || "");
      if (!centerId) continue;
      const resourceId = `center:${centerId}:${orderId}:${item.resourceId}`;

      // The former identifier was order-scoped but omitted the plan. If it exists,
      // this historical grant was already accounted; do not add quota or revive it.
      const legacy = await db.entitlement.findFirst({where:{orderId,resourceType:"storage",resourceId:"center:"+centerId},select:{id:true}});
      if (legacy) continue;
      const alreadyGranted = await db.entitlement.findFirst({
        where: { orderId, resourceType: "storage", resourceId },
        select: { id: true },
      });

      // Existing and missing historic grants both need no automatic quota increase on replay.
      // The normal paid transition is atomic; any truly inconsistent historic order needs reconciliation.
      if (replay) continue;
      await grantEntitlement(
        {
          userId,
          resourceType: "storage",
          resourceId,
          source: "order",
          orderId,
          paymentId: paymentId || null,
          metadata: { ...metadata, centerId },
        },
        db
      );

      if (!alreadyGranted) {
        const gb = Number(metadata.gb || 0)*item.quantity;
        if (gb > 0) {
          await db.trainingCenter.update({where:{id:centerId},data:{storageQuotaGb:{increment:gb}}});
        }
        await db.instructorStoragePurchase
          .create({
            data: {
              instructorId: userId,
              centerId,
              amountGb: gb,
              amountUsd: fromMinorUnits(item.totalMinor, "USD"),
              status: "Paye",
            } as never,
          })
          ;
      }
      continue;
    }

    if (item.itemType === "subscription") {
      await activateSubscriptionForOrder(orderId, paymentId, db);
    }
  }
}

/** Échec de paiement : la commande ne donne aucun droit. */
export async function markOrderFailed(orderId: string) {
  await prisma.marketplaceOrder.updateMany({
    where: { id: orderId, status: "En_attente_API" },
    data: { status: "Echoue" },
  });
}

/** Annulation d'une commande encore en attente (par son acheteur). */
export async function cancelPendingOrder(orderId: string, userId: string) {
  const order = await prisma.marketplaceOrder.findUnique({ where: { id: orderId } });
  if (!order) throw new PaymentError(404, "ORDER_NOT_FOUND", "Commande introuvable.");
  if (order.buyerUserId !== userId) {
    throw new PaymentError(403, "ORDER_FORBIDDEN", "Cette commande ne vous appartient pas.");
  }
  if (order.status !== "En_attente_API") {
    throw new PaymentError(409, "ORDER_STATE", "Cette commande ne peut plus être annulée.");
  }

  await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM marketplace_orders WHERE CAST(id AS text) = ${orderId} FOR UPDATE`;
    if(await tx.paymentTransaction.count({where:{orderId,status:"Valide"}}))throw new PaymentError(409,"ORDER_PAID","Un paiement a déjà été confirmé.");
    const changed=await tx.marketplaceOrder.updateMany({where:{id:orderId,buyerUserId:userId,status:"En_attente_API"},data:{status:"Annule",cancelledAt:new Date()}});
    if(changed.count!==1)throw new PaymentError(409,"ORDER_STATE","Cette commande ne peut plus être annulée.");
    await tx.paymentTransaction.updateMany({where:{orderId,status:"En_attente"},data:{status:"Echoue",failureReason:"Commande annulée par le client."}});
  });
  return { success: true };
}

/** Détail brut d'une commande (aucun contrôle d'accès — usage interne). */
export async function getOrderById(orderId: string) {
  const order = await prisma.marketplaceOrder.findUnique({
    where: { id: orderId },
    include: {
      items: true,
      payments: {
        select: {
          id: true,
          provider: true,
          status: true,
          amountMinor: true,
          currency: true,
          checkoutUrl: true,
          confirmedAt: true,
          failureReason: true,
          createdAt: true,
        },
      },
      refunds: true,
      subscription: {
        select: { id: true, status: true, currentPeriodEnd: true, cancelAtPeriodEnd: true },
      },
    },
  });
  if (!order) throw new PaymentError(404, "ORDER_NOT_FOUND", "Commande introuvable.");
  return order;
}

/** Détail d'une commande, réservé à son acheteur (ou à un admin). */
export async function getOrderForUser(
  orderId: string,
  viewer: { userId?: string; email?: string; isAdmin?: boolean }
) {
  const order = await getOrderById(orderId);

  if (!viewer.isAdmin) {
    const email = String(viewer.email || "").toLowerCase();
    const owns =
      (!!viewer.userId && order.buyerUserId === viewer.userId) ||
      (!order.buyerUserId && !!email && String(order.buyerEmail || "").toLowerCase() === email);
    if (!owns) {
      throw new PaymentError(403, "ORDER_FORBIDDEN", "Cette commande ne vous appartient pas.");
    }
  }
  return order;
}



