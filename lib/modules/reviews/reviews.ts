// ============================================================
// FORTIA HUB — AVIS VÉRIFIÉS (formations & produits numériques)
// ------------------------------------------------------------
// Réutilise les tables EXISTANTES `course_reviews` et `product_reviews`
// (colonnes reply / hidden / updated_at ajoutées) et met à jour les
// agrégats `rating` / `reviews_count` des contenus concernés.
// Seuls les acheteurs réels (entitlement ou commande payée) peuvent
// publier un avis. Les propriétaires du contenu ne peuvent PAS noter
// leur propre contenu ni masquer les avis.
// ============================================================

import { prisma } from "@/lib/prisma";
import { ownedProductsWhere } from "@/lib/server/ownership";
import { AppError } from "@/lib/server/errors";
import { effectiveEntitlement,isSandboxEntitlement } from "@/lib/modules/payments/entitlements";
import { notifyUser } from "@/lib/services/notifyUser";
import {
  cleanComment,
  computeReviewStats,
  MAX_REPLY_LENGTH,
  normalizeRating,
  reviewMatches,
  sortToOrderByParam,
  type ReviewFilter,
  type ReviewSort,
  type ReviewStats,
  type ReviewTargetType,
} from "./rules";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeTargetType(value: unknown): ReviewTargetType {
  const type = String(value || "").trim().toLowerCase();
  if (type !== "course" && type !== "product") {
    throw new AppError(400, "INVALID_TARGET_TYPE", "Type de contenu invalide.");
  }
  return type;
}

export function requireUuid(value: unknown, message: string): string {
  const id = String(value || "").trim();
  if (!UUID_PATTERN.test(id)) throw new AppError(400, "INVALID_ID", message);
  return id;
}

export interface ReviewActor {
  id: string;
  email: string;
  name: string;
}

interface TargetInfo {
  id: string;
  title: string;
  ownerIds: string[];
  ownerEmails: string[];
}

/** Contenu ciblé + propriétaires légitimes (formateur/école ou vendeur/boutique). */
async function loadTarget(type: ReviewTargetType, targetId: string): Promise<TargetInfo> {
  if (type === "course") {
    const course = await prisma.course.findUnique({
      where: { id: targetId },
      select: {
        id: true,
        title: true,
        instructorId: true,
        center: { select: { ownerId: true } },
      },
    });
    if (!course) throw new AppError(404, "COURSE_NOT_FOUND", "Formation introuvable.");
    return {
      id: course.id,
      title: course.title,
      ownerIds: [course.instructorId, course.center?.ownerId].filter(Boolean) as string[],
      ownerEmails: [],
    };
  }

  const product = await prisma.product.findUnique({
    where: { id: targetId },
    select: {
      id: true,
      title: true,
      vendorId: true,
      store: { select: { vendorId: true, ownerEmail: true } },
    },
  });
  if (!product) throw new AppError(404, "PRODUCT_NOT_FOUND", "Produit introuvable.");
  return {
    id: product.id,
    title: product.title,
    ownerIds: [product.vendorId || product.store?.vendorId].filter(Boolean) as string[],
    ownerEmails: !product.vendorId && !product.store?.vendorId ? [product.store?.ownerEmail].filter(Boolean) as string[] : [],
  };
}

export function isTargetOwner(target: TargetInfo, actor: ReviewActor): boolean {
  if (target.ownerIds.length) return target.ownerIds.includes(actor.id);
  const email = String(actor.email || "").toLowerCase();
  return !!email && target.ownerEmails.some((entry) => String(entry).toLowerCase() === email);
}

/** Achat réel du contenu (entitlement actif OU commande payée). */
export async function hasPurchasedTarget(
  userId: string,
  type: ReviewTargetType,
  targetId: string
): Promise<boolean> {
  const grant=await prisma.entitlement.findUnique({where:{userId_resourceType_resourceId:{userId,resourceType:type,resourceId:targetId}}});
  if(grant)return await effectiveEntitlement(grant)&&!await isSandboxEntitlement(grant);
  const order = await prisma.marketplaceOrder.findFirst({
    where: {
      buyerUserId: userId,
      status: "Paye",
      payments:{none:{provider:"sandbox"}},
      OR: [
        { items: { some: { itemType: type, resourceId: targetId } } },
        ...(type === "product" ? [{ productId: targetId }] : []),
      ],
    },
    select: { id: true },
  });
  return !!order;
}

interface ReviewRow {
  id: string;
  rating: number;
  comment: string;
  reply: string;
  repliedAt: Date | null;
  hidden: boolean;
  createdAt: Date;
  updatedAt: Date;
  userId: string | null;
  user?: { name: string; avatar: string } | null;
}

function toPublicReview(row: ReviewRow, actorId?: string | null) {
  return {
    id: row.id,
    rating: row.rating,
    comment: row.comment || "",
    reply: row.reply || "",
    repliedAt: row.repliedAt ? row.repliedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    // Tous les avis publiés via ce système sont réservés aux acheteurs réels.
    verified: true,
    mine: !!actorId && row.userId === actorId,
    user: {
      name: row.user?.name || "Membre FORTIA HUB",
      avatar: row.user?.avatar || "",
    },
  };
}

const REVIEW_SELECT = {
  id: true,
  rating: true,
  comment: true,
  reply: true,
  repliedAt: true,
  hidden: true,
  createdAt: true,
  updatedAt: true,
  userId: true,
  user: { select: { name: true, avatar: true } },
} as const;

/** Statistiques réelles calculées sur les avis VISIBLES (non masqués). */
export async function getTargetStats(
  type: ReviewTargetType,
  targetId: string
): Promise<ReviewStats> {
  const grouped =
    type === "course"
      ? await prisma.courseReview.groupBy({
          by: ["rating"],
          where: { courseId: targetId, hidden: false },
          _count: { _all: true },
        })
      : await prisma.productReview.groupBy({
          by: ["rating"],
          where: { productId: targetId, hidden: false },
          _count: { _all: true },
        });

  const counts: Record<number, number> = {};
  for (const entry of grouped) {
    counts[entry.rating] = Number((entry as { _count?: { _all?: number } })._count?._all || 0);
  }
  return computeReviewStats(counts);
}

/** Recalcule `rating` et `reviews_count` du contenu (source unique côté catalogue). */
export async function refreshAggregate(type: ReviewTargetType, targetId: string) {
  const stats = await getTargetStats(type, targetId);
  if (type === "course") {
    await prisma.course
      .update({ where: { id: targetId }, data: { rating: stats.average, reviewsCount: stats.total } })
      .catch(() => null);
  } else {
    await prisma.product
      .update({ where: { id: targetId }, data: { rating: stats.average, reviewsCount: stats.total } })
      .catch(() => null);
  }
  return stats;
}

/** Liste publique paginée + statistiques (filtres, tri, « voir plus »). */
export async function listReviews(params: {
  type: ReviewTargetType;
  targetId: string;
  filter?: ReviewFilter;
  stars?: number | null;
  sort?: ReviewSort;
  limit?: number;
  offset?: number;
  actorId?: string | null;
}) {
  const { type, targetId } = params;
  const filter: ReviewFilter = params.filter || "all";
  const sort: ReviewSort = params.sort || "recent";
  const limit = Math.min(Math.max(Number(params.limit) || 10, 1), 30);
  const offset = Math.max(Number(params.offset) || 0, 0);

  const [rows, stats] = await Promise.all([
    type === "course"
      ? prisma.courseReview.findMany({
          where: { courseId: targetId, hidden: false },
          orderBy: sortToOrderByParam(sort),
          select: REVIEW_SELECT,
        })
      : prisma.productReview.findMany({
          where: { productId: targetId, hidden: false },
          orderBy: sortToOrderByParam(sort),
          select: REVIEW_SELECT,
        }),
    getTargetStats(type, targetId),
  ]);

  // Filtre métier (positif / mitigé / négatif + étoile exacte) en mémoire :
  // les filtres sont déterministes et le volume d'avis par contenu reste petit.
  const filtered = rows.filter((row) => reviewMatches(row.rating, filter, params.stars || null));
  const page = filtered.slice(offset, offset + limit);

  return {
    stats,
    total: filtered.length,
    totalAll: rows.length,
    hasMore: offset + limit < filtered.length,
    reviews: page.map((row) => toPublicReview(row as ReviewRow, params.actorId)),
  };
}

/** Éligibilité de l'utilisateur courant pour noter ce contenu. */
export async function getReviewEligibility(
  actor: ReviewActor | null,
  type: ReviewTargetType,
  targetId: string
) {
  const target = await loadTarget(type, targetId);
  if (!actor) {
    return { canReview: false, reason: "AUTH_REQUIRED", isOwner: false, purchased: false, myReview: null, targetTitle: target.title };
  }
  const isOwner = isTargetOwner(target, actor);
  const purchased = isOwner ? false : await hasPurchasedTarget(actor.id, type, targetId);

  const myReview =
    type === "course"
      ? await prisma.courseReview.findUnique({
          where: { courseId_userId: { courseId: targetId, userId: actor.id } },
          select: REVIEW_SELECT,
        })
      : await prisma.productReview.findFirst({
          where: { productId: targetId, userId: actor.id },
          orderBy: { createdAt: "desc" },
          select: REVIEW_SELECT,
        });

  const canReview = purchased && !isOwner;
  return {
    canReview,
    reason: canReview ? "" : isOwner ? "OWNER" : "PURCHASE_REQUIRED",
    isOwner,
    purchased,
    myReview: myReview ? toPublicReview(myReview as ReviewRow, actor.id) : null,
    targetTitle: target.title,
  };
}

/**
 * Publie ou met à jour l'avis de l'utilisateur (un seul avis par contenu).
 * Contrôles : note 1..5, commentaire, achat réel, propriétaire interdit.
 */
export async function upsertReview(
  actor: ReviewActor,
  type: ReviewTargetType,
  rawTargetId: unknown,
  rawRating: unknown,
  rawComment: unknown
) {
  const targetId = requireUuid(rawTargetId, "Contenu invalide.");
  const rating = normalizeRating(rawRating);
  if (rating === null) throw new AppError(400, "INVALID_RATING", "Note invalide (1 à 5 étoiles).");

  const comment = cleanComment(rawComment);
  if (comment.length < 2) {
    throw new AppError(400, "COMMENT_REQUIRED", "Merci d'écrire un commentaire (2 caractères minimum).");
  }
  if (String(rawComment ?? "").length > 2100) {
    throw new AppError(400, "COMMENT_TOO_LONG", "Commentaire trop long (2000 caractères maximum).");
  }

  const target = await loadTarget(type, targetId);
  if (isTargetOwner(target, actor)) {
    throw new AppError(403, "OWNER_CANNOT_REVIEW", "Vous ne pouvez pas noter votre propre contenu.");
  }
  if (!(await hasPurchasedTarget(actor.id, type, targetId))) {
    throw new AppError(
      403,
      "PURCHASE_REQUIRED",
      "Seuls les acheteurs de ce contenu peuvent publier un avis."
    );
  }

  // S'agit-il d'un NOUVEL avis (ou d'une mise à jour) ? Sert à ne pas
  // notifier deux fois le professionnel.
  const existingReview =
    type === "course"
      ? await prisma.courseReview.findUnique({
          where: { courseId_userId: { courseId: targetId, userId: actor.id } },
          select: { id: true },
        })
      : await prisma.productReview.findFirst({
          where: { productId: targetId, userId: actor.id },
          select: { id: true },
        });
  const isNewReview = !existingReview;

  let reviewId = "";
  if (type === "course") {
    const saved = await prisma.courseReview.upsert({
      where: { courseId_userId: { courseId: targetId, userId: actor.id } },
      create: { courseId: targetId, userId: actor.id, rating, comment },
      update: { rating, comment },
      select: { id: true },
    });
    reviewId = saved.id;
  } else {
    const existing = await prisma.productReview.findFirst({
      where: { productId: targetId, userId: actor.id },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (existing) {
      await prisma.productReview.update({
        where: { id: existing.id },
        data: { rating, comment },
      });
      reviewId = existing.id;
    } else {
      const created = await prisma.productReview.create({
        data: { productId: targetId, userId: actor.id, rating, comment },
        select: { id: true },
      });
      reviewId = created.id;
    }
  }

  const stats = await refreshAggregate(type, targetId);

  // Prévenir le formateur / vendeur propriétaire d'un NOUVEL avis (push + in-app).
  if (isNewReview) {
    try {
      let ownerId: string | null = null;
      let title = "";
      if (type === "course") {
        const course = await prisma.course.findUnique({
          where: { id: targetId },
          select: { title: true, instructorId: true, center: { select: { ownerId: true } } },
        });
        ownerId = course?.instructorId || course?.center?.ownerId || null;
        title = course?.title || "Votre formation";
      } else {
        const product = await prisma.product.findUnique({
          where: { id: targetId },
          select: { title: true, vendorId: true, store: { select: { vendorId: true } } },
        });
        ownerId = product?.vendorId || product?.store?.vendorId || null;
        title = product?.title || "Votre produit";
      }
      if (ownerId && ownerId !== actor.id) {
        await notifyUser(ownerId, {
          title: "Nouvel avis reçu ⭐",
          message: `${title} — ${rating}/5 : ${comment.slice(0, 90)}`,
          type: "info",
          linkTab: type === "course" ? "instructor" : "vendor",
        });
      }
    } catch {
      // Best-effort
    }
  }

  return { success: true, reviewId, stats };
}

/** Supprime l'avis DU membre connecté (jamais celui d'un autre). */
export async function deleteOwnReview(actor: ReviewActor, type: ReviewTargetType, rawReviewId: unknown) {
  const reviewId = requireUuid(rawReviewId, "Avis invalide.");
  if (type === "course") {
    const review = await prisma.courseReview.findUnique({
      where: { id: reviewId },
      select: { id: true, userId: true, courseId: true },
    });
    if (!review) throw new AppError(404, "REVIEW_NOT_FOUND", "Avis introuvable.");
    if (review.userId !== actor.id) {
      throw new AppError(403, "REVIEW_FORBIDDEN", "Vous ne pouvez supprimer que votre propre avis.");
    }
    await prisma.courseReview.delete({ where: { id: review.id } });
    const stats = await refreshAggregate("course", review.courseId);
    return { success: true, stats };
  }

  const review = await prisma.productReview.findUnique({
    where: { id: reviewId },
    select: { id: true, userId: true, productId: true },
  });
  if (!review) throw new AppError(404, "REVIEW_NOT_FOUND", "Avis introuvable.");
  if (review.userId !== actor.id) {
    throw new AppError(403, "REVIEW_FORBIDDEN", "Vous ne pouvez supprimer que votre propre avis.");
  }
  await prisma.productReview.delete({ where: { id: review.id } });
  const stats = await refreshAggregate("product", review.productId);
  return { success: true, stats };
}

/** Réponse publique du formateur / vendeur propriétaire du contenu. */
export async function replyToReview(
  actor: ReviewActor,
  type: ReviewTargetType,
  rawReviewId: unknown,
  rawReply: unknown
) {
  const reviewId = requireUuid(rawReviewId, "Avis invalide.");
  const reply = cleanComment(rawReply, MAX_REPLY_LENGTH);
  if (reply.length < 2) {
    throw new AppError(400, "REPLY_REQUIRED", "La réponse est vide.");
  }

  if (type === "course") {
    const review = await prisma.courseReview.findUnique({
      where: { id: reviewId },
      select: { id: true, courseId: true },
    });
    if (!review) throw new AppError(404, "REVIEW_NOT_FOUND", "Avis introuvable.");
    const target = await loadTarget("course", review.courseId);
    if (!isTargetOwner(target, actor)) {
      throw new AppError(403, "REPLY_FORBIDDEN", "Seul le formateur de cette formation peut répondre.");
    }
    await prisma.courseReview.update({
      where: { id: review.id },
      data: { reply, repliedAt: new Date(), repliedBy: actor.id },
    });
    return { success: true, reply };
  }

  const review = await prisma.productReview.findUnique({
    where: { id: reviewId },
    select: { id: true, productId: true },
  });
  if (!review) throw new AppError(404, "REVIEW_NOT_FOUND", "Avis introuvable.");
  const target = await loadTarget("product", review.productId);
  if (!isTargetOwner(target, actor)) {
    throw new AppError(403, "REPLY_FORBIDDEN", "Seul le vendeur de ce produit peut répondre.");
  }
  await prisma.productReview.update({
    where: { id: review.id },
    data: { reply, repliedAt: new Date(), repliedBy: actor.id },
  });
  return { success: true, reply };
}

/** Signale un avis abusif (contenu figé dans `excerpt`). */
export async function reportReview(
  actor: ReviewActor,
  type: ReviewTargetType,
  rawReviewId: unknown,
  raw: { reason?: unknown; details?: unknown }
) {
  const reviewId = requireUuid(rawReviewId, "Avis invalide.");
  const review =
    type === "course"
      ? await prisma.courseReview.findUnique({
          where: { id: reviewId },
          select: { id: true, userId: true, comment: true },
        })
      : await prisma.productReview.findUnique({
          where: { id: reviewId },
          select: { id: true, userId: true, comment: true },
        });
  if (!review) throw new AppError(404, "REVIEW_NOT_FOUND", "Avis introuvable.");
  if (review.userId && review.userId === actor.id) {
    throw new AppError(400, "OWN_REVIEW", "Vous ne pouvez pas signaler votre propre avis.");
  }

  const targetType = type === "course" ? "course_review" : "product_review";
  const existing = await prisma.contentReport.findFirst({
    where: { targetType, targetId: review.id, reporterId: actor.id, status: "open" },
    select: { id: true },
  });
  if (existing) return { success: true, reportId: existing.id, duplicate: true };

  const report = await prisma.contentReport.create({
    data: {
      targetType,
      targetId: review.id,
      reporterId: actor.id,
      reason: String(raw.reason || "other").trim().slice(0, 60),
      details: String(raw.details || "").trim().slice(0, 500),
      excerpt: review.comment.slice(0, 220),
    },
    select: { id: true, status: true },
  });
  return { success: true, reportId: report.id, duplicate: false };
}


/**
 * Avis reçus sur les contenus DU professionnel connecté (formateur ou vendeur).
 * Il voit tout, y compris les avis négatifs : il ne peut ni les masquer ni
 * les supprimer — seul un administrateur le peut.
 */
export async function listManageableReviews(
  actor: ReviewActor,
  type: ReviewTargetType,
  targetId?: string | null
) {
  let ids: string[] = [];
  const titles = new Map<string, string>();

  if (type === "course") {
    const courses = await prisma.course.findMany({
      where: {
        OR: [{ instructorId: actor.id }, { center: { ownerId: actor.id } }],
      },
      select: { id: true, title: true },
    });
    ids = courses.map((row) => row.id);
    for (const row of courses) titles.set(row.id, row.title);
  } else {
    const email = String(actor.email || "").toLowerCase();
    const products = await prisma.product.findMany({
      where: ownedProductsWhere(actor.id,email),
      select: { id: true, title: true },
    });
    ids = products.map((row) => row.id);
    for (const row of products) titles.set(row.id, row.title);
  }

  const wanted = targetId && UUID_PATTERN.test(String(targetId)) ? String(targetId) : null;
  if (wanted) ids = ids.filter((id) => id === wanted);
  if (ids.length === 0) return { reviews: [], total: 0, hiddenCount: 0 };

  if (type === "course") {
    const rows = await prisma.courseReview.findMany({
      where: { courseId: { in: ids } },
      orderBy: { createdAt: "desc" },
      take: 150,
      select: { ...REVIEW_SELECT, courseId: true },
    });
    return {
      reviews: rows.map((row) => ({
        ...toPublicReview(row as ReviewRow),
        targetId: row.courseId,
        targetTitle: titles.get(row.courseId) || "Formation",
      })),
      total: rows.length,
      hiddenCount: rows.filter((row) => row.hidden).length,
    };
  }

  const rows = await prisma.productReview.findMany({
    where: { productId: { in: ids } },
    orderBy: { createdAt: "desc" },
    take: 150,
    select: { ...REVIEW_SELECT, productId: true },
  });
  return {
    reviews: rows.map((row) => ({
      ...toPublicReview(row as ReviewRow),
      targetId: row.productId,
      targetTitle: titles.get(row.productId) || "Produit",
    })),
    total: rows.length,
    hiddenCount: rows.filter((row) => row.hidden).length,
  };
}

/** Signalements pour la modération (extrait figé, jamais toute la messagerie). */
export async function listModerationReports(status: "open" | "all" = "open") {
  const reports = await prisma.contentReport.findMany({
    where: status === "open" ? { status: "open" } : {},
    orderBy: { createdAt: "desc" },
    take: 120,
    include: { reporter: { select: { name: true } } },
  });

  const courseReviewIds = reports
    .filter((r) => r.targetType === "course_review")
    .map((r) => r.targetId);
  const productReviewIds = reports
    .filter((r) => r.targetType === "product_review")
    .map((r) => r.targetId);

  const [courseReviews, productReviews] = await Promise.all([
    courseReviewIds.length
      ? prisma.courseReview.findMany({
          where: { id: { in: courseReviewIds } },
          select: {
            id: true,
            courseId: true,
            rating: true,
            comment: true,
            hidden: true,
            course: { select: { title: true } },
            user: { select: { name: true } },
          },
        })
      : Promise.resolve([]),
    productReviewIds.length
      ? prisma.productReview.findMany({
          where: { id: { in: productReviewIds } },
          select: {
            id: true,
            productId: true,
            rating: true,
            comment: true,
            hidden: true,
            product: { select: { title: true } },
            user: { select: { name: true } },
          },
        })
      : Promise.resolve([]),
  ]);

  const courseMap = new Map(courseReviews.map((r) => [r.id, r]));
  const productMap = new Map(productReviews.map((r) => [r.id, r]));

  return reports.map((report) => {
    const review =
      report.targetType === "course_review"
        ? courseMap.get(report.targetId)
        : report.targetType === "product_review"
          ? productMap.get(report.targetId)
          : null;
    return {
      id: report.id,
      targetType: report.targetType,
      targetId: report.targetId,
      reason: report.reason,
      details: report.details,
      excerpt: report.excerpt,
      attachments: Array.isArray(report.attachments)
        ? (report.attachments as unknown[]).map((value) => String(value || "")).filter(Boolean)
        : [],
      status: report.status,
      createdAt: report.createdAt.toISOString(),
      reporterName: report.reporter?.name || "Membre",
      resolvedAt: report.resolvedAt ? report.resolvedAt.toISOString() : null,
      resolutionNote: report.resolutionNote,
      targetTitle:
        report.targetType === "course_review" && review
          ? (review as { course?: { title?: string } }).course?.title || "Formation"
          : report.targetType === "product_review" && review
            ? (review as { product?: { title?: string } }).product?.title || "Produit"
            : report.targetType === "message"
              ? "Message privé (extrait signalé)"
              : report.targetType === "conversation"
                ? "Conversation signalée (litige / arnaque)"
                : "Contenu supprimé",
      rating: review ? (review as { rating?: number }).rating || null : null,
      reviewHidden: review ? !!(review as { hidden?: boolean }).hidden : null,
      authorName: review ? (review as { user?: { name?: string } }).user?.name || "Membre" : null,
      reviewText: review
        ? (review as { comment?: string }).comment || ""
        : report.excerpt || "",
    };
  });
}

/**
 * Modération d'un avis par un administrateur : masquer / restaurer / supprimer.
 * Un avis n'est JAMAIS supprimé parce qu'il est négatif : seule la modération
 * administrative peut agir (jamais le vendeur/formateur).
 */
export async function adminModerateReview(
  adminId: string,
  type: ReviewTargetType,
  rawReviewId: unknown,
  action: unknown
) {
  const reviewId = requireUuid(rawReviewId, "Avis invalide.");
  const verb = String(action || "").trim().toLowerCase();
  if (!["hide", "restore", "delete"].includes(verb)) {
    throw new AppError(400, "INVALID_ACTION", "Action de modération invalide.");
  }

  const targetType = type === "course" ? "course_review" : "product_review";
  let targetId = "";

  if (type === "course") {
    const review = await prisma.courseReview.findUnique({
      where: { id: reviewId },
      select: { id: true, courseId: true },
    });
    if (!review) throw new AppError(404, "REVIEW_NOT_FOUND", "Avis introuvable.");
    targetId = review.courseId;
    if (verb === "delete") {
      await prisma.courseReview.delete({ where: { id: review.id } });
    } else {
      await prisma.courseReview.update({
        where: { id: review.id },
        data: { hidden: verb === "hide" },
      });
    }
  } else {
    const review = await prisma.productReview.findUnique({
      where: { id: reviewId },
      select: { id: true, productId: true },
    });
    if (!review) throw new AppError(404, "REVIEW_NOT_FOUND", "Avis introuvable.");
    targetId = review.productId;
    if (verb === "delete") {
      await prisma.productReview.delete({ where: { id: review.id } });
    } else {
      await prisma.productReview.update({
        where: { id: review.id },
        data: { hidden: verb === "hide" },
      });
    }
  }

  // Les signalements ouverts liés à cet avis sont clôturés (traçabilité conservée).
  await prisma.contentReport.updateMany({
    where: { targetType, targetId: reviewId, status: "open" },
    data: {
      status: "resolved",
      resolvedBy: adminId,
      resolvedAt: new Date(),
      resolutionNote: `Avis ${verb === "hide" ? "masqué" : verb === "restore" ? "restauré" : "supprimé"} par la modération`,
    },
  });

  const stats = await refreshAggregate(type, targetId);
  return { success: true, action: verb, stats };
}

/** Clôt un signalement (résolu ou rejeté) — l'historique reste en base. */
export async function adminResolveReport(
  adminId: string,
  rawReportId: unknown,
  status: unknown,
  note: unknown
) {
  const reportId = requireUuid(rawReportId, "Signalement invalide.");
  const finalStatus = String(status || "").trim().toLowerCase();
  if (!["resolved", "dismissed"].includes(finalStatus)) {
    throw new AppError(400, "INVALID_STATUS", "Statut de signalement invalide.");
  }
  const report = await prisma.contentReport.findUnique({
    where: { id: reportId },
    select: { id: true },
  });
  if (!report) throw new AppError(404, "REPORT_NOT_FOUND", "Signalement introuvable.");

  await prisma.contentReport.update({
    where: { id: report.id },
    data: {
      status: finalStatus,
      resolvedBy: adminId,
      resolvedAt: new Date(),
      resolutionNote: String(note || "").trim().slice(0, 500),
    },
  });
  return { success: true, status: finalStatus };
}

export { RATING_LABELS } from "./rules";





