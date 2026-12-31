// ============================================================
// FORTIA HUB — MESSAGERIE PRIVÉE (chat universel)
// ------------------------------------------------------------
// • Une conversation = (formation OU produit, apprenant, professionnel)
//   — unique : jamais de doublon, jamais de groupe.
// • OUVERTE À TOUS les membres connectés : on peut écrire au formateur
//   d'une formation ou au vendeur d'un produit AVANT achat (question
//   préalable). Le professionnel est TOUJOURS le propriétaire réel.
// • Présence : « en ligne » / « vu à … » via users.last_active_at.
// • Aucune donnée n'est acceptée du client sans vérification serveur.
// ============================================================

import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/server/errors";
import { hasEntitlement,effectiveEntitlement } from "@/lib/modules/payments/entitlements";
import { toMinorUnits } from "@/lib/modules/payments/money";
import { notifyUser } from "@/lib/services/notifyUser";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MESSAGE_LENGTH = 2000;
const DUPLICATE_WINDOW_MS = 10_000;
/** Fenêtre pendant laquelle un membre est considéré « en ligne ». */
const ONLINE_WINDOW_MS = 90_000;

export interface Presence {
  online: boolean;
  lastSeenAt: string | null;
}

/** Enregistre l'activité de l'utilisateur (présence). Best-effort, jamais bloquant. */
export async function touchPresence(userId: string): Promise<void> {
  if (!UUID_PATTERN.test(String(userId || ""))) return;
  try {
    await prisma.user.update({
      where: { id: userId },
      data: { lastActiveAt: new Date() },
      select: { id: true },
    });
  } catch {
    // La présence ne doit jamais faire échouer une requête métier.
  }
}

/** « en ligne » si actif dans les 90 dernières secondes, sinon « vu à … ». */
export function toPresence(lastActiveAt: Date | null | undefined): Presence {
  if (!lastActiveAt) return { online: false, lastSeenAt: null };
  const online = Date.now() - lastActiveAt.getTime() < ONLINE_WINDOW_MS;
  return { online, lastSeenAt: lastActiveAt.toISOString() };
}

export function isUuid(value: unknown): boolean {
  return UUID_PATTERN.test(String(value || "").trim());
}

function requireUuid(value: unknown, message: string): string {
  const id = String(value || "").trim();
  if (!UUID_PATTERN.test(id)) throw new AppError(400, "INVALID_ID", message);
  return id;
}

/** Compte autorisé à utiliser la messagerie (non suspendu / bloqué). */
async function assertMessagingAllowed(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, accountStatus: true, isActive: true },
  });
  if (!user) throw new AppError(404, "USER_NOT_FOUND", "Utilisateur introuvable.");
  if (!user.isActive || String(user.accountStatus || "active") !== "active") {
    throw new AppError(403, "MESSAGING_BLOCKED", "Votre compte ne permet pas la messagerie.");
  }
}

export async function hasCourseAccess(userId: string, courseId: string): Promise<boolean> {
  const grant=await prisma.entitlement.findUnique({where:{userId_resourceType_resourceId:{userId,resourceType:"course",resourceId:courseId}}});
  if(grant)return effectiveEntitlement(grant);
  const paidOrder = await prisma.marketplaceOrder.findFirst({
    where: {
      buyerUserId: userId,
      status: "Paye",
      payments:{none:{provider:"sandbox"}},
      items: { some: { itemType: "course", resourceId: courseId } },
    },
    select: { id: true },
  });
  return !!paidOrder;
}

interface CourseForMessaging {
  id: string;
  title: string;
  slug: string;
  instructorId: string | null;
  centerId: string | null;
  center: { ownerId: string | null } | null;
}

/** Formateur responsable de la formation (jamais choisi par le client). */
export function instructorOfCourse(course: CourseForMessaging): string | null {
  if (course.instructorId) return course.instructorId;
  return course.center?.ownerId || null;
}

async function loadCourse(courseId: string): Promise<CourseForMessaging> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      id: true,
      title: true,
      slug: true,
      instructorId: true,
      centerId: true,
      center: { select: { ownerId: true } },
    },
  });
  if (!course) throw new AppError(404, "COURSE_NOT_FOUND", "Formation introuvable.");
  return course;
}

/**
 * Ouvre (ou retrouve) la conversation avec le FORMATEUR d'une formation.
 * Accessible à tout membre connecté (question avant achat comprise) :
 * c'est le formateur propriétaire de la formation qui est contacté.
 */
export async function ensureLearnerConversation(userId: string, courseId: string) {
  const course = await loadCourse(requireUuid(courseId, "Formation invalide."));
  await assertMessagingAllowed(userId);

  const instructorId = instructorOfCourse(course);
  if (!instructorId) {
    throw new AppError(409, "NO_INSTRUCTOR", "Cette formation n'a pas de formateur joignable.");
  }
  if (instructorId === userId) {
    throw new AppError(400, "SELF_CONVERSATION", "Vous ne pouvez pas vous écrire à vous-même.");
  }

  const conversation = await findOrCreateConversation({
    learnerId: userId,
    instructorId,
    kind: "course",
    targetId: course.id,
    title: course.title,
  });

  await touchPresence(userId);
  return { conversationId: conversation.id };
}

/**
 * UN SEUL chat par binôme (client ↔ professionnel).
 * Le contenu (formation / produit) est rattaché au chat comme sujet : si le
 * client écrit pour un autre achat du même professionnel, il retrouve le
 * même fil et le nouveau contenu vient s'y ajouter.
 */
async function findOrCreateConversation(params: {
  learnerId: string;
  instructorId: string;
  kind: "course" | "product" | "direct";
  targetId: string;
  title: string;
}): Promise<{ id: string }> {
  const existing = await prisma.conversation.findFirst({
    where: { learnerId: params.learnerId, instructorId: params.instructorId },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });

  let conversationId = existing?.id || "";
  if (!conversationId) {
    const created = await prisma.conversation.create({
      data: {
        learnerId: params.learnerId,
        instructorId: params.instructorId,
        ...(params.kind === "course"
          ? { courseId: params.targetId }
          : params.kind === "product"
            ? { productId: params.targetId }
            : {}),
      },
      select: { id: true },
    });
    conversationId = created.id;
  }

  // Sujet rattaché au fil (idempotent : jamais deux fois le même contenu).
  await prisma.conversationContext
    .upsert({
      where: {
        conversationId_kind_targetId: {
          conversationId,
          kind: params.kind,
          targetId: params.targetId,
        },
      },
      create: {
        conversationId,
        kind: params.kind,
        targetId: params.targetId,
        title: params.title.slice(0, 200),
      },
      update: { title: params.title.slice(0, 200) },
    })
    .catch(() => null);

  return { id: conversationId };
}

interface ProductForMessaging {
  id: string;
  title: string;
  slug: string;
  vendorId: string | null;
  store: { ownerEmail: string; vendorId: string | null } | null;
}

async function loadProduct(productId: string): Promise<ProductForMessaging> {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: {
      id: true,
      title: true,
      slug: true,
      vendorId: true,
      store: { select: { ownerEmail: true, vendorId: true } },
    },
  });
  if (!product) throw new AppError(404, "PRODUCT_NOT_FOUND", "Produit introuvable.");
  return product;
}

/** Vendeur responsable du produit (jamais choisi par le client). */
export async function vendorOfProduct(product: ProductForMessaging): Promise<string | null> {
  if (product.vendorId) return product.vendorId;
  if (product.store?.vendorId) return product.store.vendorId;
  const email = String(product.store?.ownerEmail || "").trim().toLowerCase();
  if (!email) return null;
  const owner = await prisma.user.findFirst({
    where: { email },
    select: { id: true },
  });
  return owner?.id || null;
}

/**
 * Ouvre (ou retrouve) la conversation avec le VENDEUR d'un produit numérique
 * (« Contacter le vendeur » depuis la fiche produit). Aucun achat requis.
 */
export async function ensureProductConversation(userId: string, productId: string) {
  const product = await loadProduct(requireUuid(productId, "Produit invalide."));
  await assertMessagingAllowed(userId);

  const vendorId = await vendorOfProduct(product);
  if (!vendorId) {
    throw new AppError(409, "NO_VENDOR", "Ce produit n'a pas de vendeur joignable.");
  }
  if (vendorId === userId) {
    throw new AppError(400, "SELF_CONVERSATION", "Vous ne pouvez pas vous écrire à vous-même.");
  }

  const conversation = await findOrCreateConversation({
    learnerId: userId,
    instructorId: vendorId,
    kind: "product",
    targetId: product.id,
    title: product.title,
  });

  await touchPresence(userId);
  return { conversationId: conversation.id };
}

/**
 * Conversation DIRECTE avec un membre (ex. freelance, prestataire) :
 * aucun contenu requis — on écrit simplement à la personne.
 */
export async function ensureDirectConversation(userId: string, rawTargetId: string) {
  const targetId = requireUuid(rawTargetId, "Destinataire invalide.");
  await assertMessagingAllowed(userId);
  if (targetId === userId) {
    throw new AppError(400, "SELF_CONVERSATION", "Vous ne pouvez pas vous écrire à vous-même.");
  }

  const target = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true, name: true, isActive: true, accountStatus: true },
  });
  if (!target) throw new AppError(404, "USER_NOT_FOUND", "Destinataire introuvable.");
  if (!target.isActive || String(target.accountStatus || "active") !== "active") {
    throw new AppError(403, "TARGET_UNAVAILABLE", "Ce membre ne peut pas recevoir de messages.");
  }

  const conversation = await findOrCreateConversation({
    learnerId: userId,
    instructorId: targetId,
    kind: "direct",
    targetId,
    title: target.name || "Discussion directe",
  });

  await touchPresence(userId);
  return { conversationId: conversation.id };
}

/** La conversation existe-t-elle APRÈS vérification des droits ? */
async function loadConversationForUser(userId: string, conversationId: string) {
  const id = requireUuid(conversationId, "Conversation invalide.");
  const conversation = await prisma.conversation.findUnique({
    where: { id },
    select: {
      id: true,
      courseId: true,
      productId: true,
      learnerId: true,
      instructorId: true,
      learnerLastReadAt: true,
      instructorLastReadAt: true,
      archivedByLearner: true,
      archivedByInstructor: true,
      course: { select: { id: true, title: true, slug: true, image: true } },
      product: { select: { id: true, title: true, slug: true, image: true } },
      learner: { select: { id: true, name: true, avatar: true, lastActiveAt: true } },
      instructor: { select: { id: true, name: true, avatar: true, lastActiveAt: true } },
    },
  });
  if (!conversation) throw new AppError(404, "CONVERSATION_NOT_FOUND", "Conversation introuvable.");

  const isLearner = conversation.learnerId === userId;
  const isInstructor = conversation.instructorId === userId;
  if (!isLearner && !isInstructor) {
    throw new AppError(403, "CONVERSATION_FORBIDDEN", "Cette conversation ne vous appartient pas.");
  }
  return { conversation, isLearner, isInstructor };
}

export type ConversationContextKind = "course" | "product" | "direct";

/** Ce dont parle le fil : une formation OU un produit numérique. */
export interface ConversationContext {
  kind: ConversationContextKind;
  id: string;
  title: string;
  slug: string;
  image: string;
}

export type ConversationRole = "learner" | "instructor" | "vendor";

/** Un fil de formation est porté par le formateur, un fil produit par le vendeur. */
function professionalRoleOf(row: { courseId: string | null }): "instructor" | "vendor" {
  return row.courseId ? "instructor" : "vendor";
}

export interface ConversationListItem {
  id: string;
  role: ConversationRole;
  other: {
    id: string;
    name: string;
    avatar: string;
    role: ConversationRole;
    presence: Presence;
  };
  context: ConversationContext;
  /** Compatibilité : contexte projeté sur la forme « course » (titre du produit si produit). */
  course: { id: string; title: string; slug: string; image: string };
  lastMessageAt: string | null;
  lastMessagePreview: string;
  unread: number;
  archived: boolean;
}

/**
 * Conversations de l'utilisateur : en tant qu'apprenant ET en tant que
 * professionnel (formateur de formations / vendeur de produits).
 */
export async function listConversations(
  userId: string,
  options: {
    role?: "learner" | "instructor" | "vendor" | "professional" | "all";
    archived?: boolean;
  } = {}
): Promise<ConversationListItem[]> {
  const role = options.role || "all";
  const where =
    role === "learner"
      ? { learnerId: userId }
      : role === "instructor" || role === "vendor" || role === "professional"
        ? { instructorId: userId }
        : { OR: [{ learnerId: userId }, { instructorId: userId }] };

  const rows = await prisma.conversation.findMany({
    where,
    orderBy: [{ lastMessageAt: "desc" }, { createdAt: "desc" }],
    take: 60,
    select: {
      id: true,
      courseId: true,
      productId: true,
      learnerId: true,
      instructorId: true,
      lastMessageAt: true,
      lastMessagePreview: true,
      learnerLastReadAt: true,
      instructorLastReadAt: true,
      archivedByLearner: true,
      archivedByInstructor: true,
      course: { select: { id: true, title: true, slug: true, image: true } },
      product: { select: { id: true, title: true, slug: true, image: true } },
      learner: { select: { id: true, name: true, avatar: true, lastActiveAt: true } },
      instructor: { select: { id: true, name: true, avatar: true, lastActiveAt: true } },
      contexts: {
        orderBy: { createdAt: "asc" },
        take: 1,
        select: { kind: true, targetId: true, title: true },
      },
    },
  });

  const items: ConversationListItem[] = [];
  for (const row of rows) {
    const isProfessional = row.instructorId === userId;
    const archived = isProfessional ? row.archivedByInstructor : row.archivedByLearner;
    if (archived !== (options.archived ?? false)) continue;

    const since = isProfessional ? row.instructorLastReadAt : row.learnerLastReadAt;
    const unread = await prisma.message.count({
      where: {
        conversationId: row.id,
        senderId: { not: userId },
        ...(since ? { createdAt: { gt: since } } : {}),
      },
    });

    const other = isProfessional ? row.learner : row.instructor;
    const professionalRole = professionalRoleOf(row);
    const subject = row.contexts?.[0] || null;
    const context: ConversationContext = row.course
      ? {
          kind: "course",
          id: row.course.id,
          title: row.course.title,
          slug: row.course.slug || "",
          image: row.course.image || "",
        }
      : row.product
        ? {
            kind: "product",
            id: row.product.id,
            title: row.product.title || "Produit numérique",
            slug: row.product.slug || "",
            image: row.product.image || "",
          }
        : {
            kind: subject?.kind === "direct" ? "direct" : "product",
            id: subject?.targetId || "",
            title: subject?.title || "Discussion directe",
            slug: "",
            image: "",
          };

    items.push({
      id: row.id,
      role: isProfessional ? professionalRole : "learner",
      other: {
        id: other.id,
        name: other.name,
        avatar: other.avatar || "",
        role: isProfessional ? "learner" : professionalRole,
        presence: toPresence(other.lastActiveAt),
      },
      context,
      course: { id: context.id, title: context.title, slug: context.slug, image: context.image },
      lastMessageAt: row.lastMessageAt ? row.lastMessageAt.toISOString() : null,
      lastMessagePreview: row.lastMessagePreview || "",
      unread,
      archived,
    });
  }

  // Dernière activité d'abord (conversations jamais utilisées en bas).
  items.sort((a, b) => {
    const ta = a.lastMessageAt ? Date.parse(a.lastMessageAt) : 0;
    const tb = b.lastMessageAt ? Date.parse(b.lastMessageAt) : 0;
    return tb - ta;
  });
  return items;
}

/** Détail d'une conversation (participants, contexte, présence). */
export async function getConversationDetail(userId: string, conversationId: string) {
  const { conversation, isLearner, isInstructor } = await loadConversationForUser(
    userId,
    conversationId
  );
  const other = isLearner ? conversation.instructor : conversation.learner;
  const professionalRole = professionalRoleOf(conversation);
  const context: ConversationContext = conversation.course
    ? {
        kind: "course",
        id: conversation.course.id,
        title: conversation.course.title,
        slug: conversation.course.slug || "",
        image: conversation.course.image || "",
      }
    : conversation.product
      ? {
          kind: "product",
          id: conversation.product.id,
          title: conversation.product.title || "Produit numérique",
          slug: conversation.product.slug || "",
          image: conversation.product.image || "",
        }
      : {
          kind: "direct",
          id: "",
          title: "Discussion directe",
          slug: "",
          image: "",
        };

  await touchPresence(userId);

  // Sujets rattachés au fil (le chat peut couvrir plusieurs achats).
  const subjectRows = await prisma.conversationContext.findMany({
    where: { conversationId: conversation.id },
    orderBy: { createdAt: "asc" },
    select: { kind: true, targetId: true, title: true },
  });
  const courseIds = subjectRows.filter((s) => s.kind === "course").map((s) => s.targetId);
  const productIds = subjectRows.filter((s) => s.kind === "product").map((s) => s.targetId);
  const [courseSlugs, productSlugs] = await Promise.all([
    courseIds.length
      ? prisma.course.findMany({ where: { id: { in: courseIds } }, select: { id: true, slug: true } })
      : Promise.resolve([] as Array<{ id: string; slug: string }>),
    productIds.length
      ? prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, slug: true } })
      : Promise.resolve([] as Array<{ id: string; slug: string }>),
  ]);
  const contexts = subjectRows.map((subject) => {
    const kind: "course" | "product" | "direct" =
      subject.kind === "product" ? "product" : subject.kind === "direct" ? "direct" : "course";
    const slug =
      kind === "direct"
        ? ""
        : kind === "product"
          ? productSlugs.find((p) => p.id === subject.targetId)?.slug || ""
          : courseSlugs.find((c) => c.id === subject.targetId)?.slug || "";
    return { kind, id: subject.targetId, title: subject.title, slug };
  });
  if (contexts.length === 0) {
    contexts.push({ kind: context.kind, id: context.id, title: context.title, slug: context.slug });
  }

  return {
    id: conversation.id,
    role: (isInstructor ? professionalRole : "learner") as ConversationRole,
    other: {
      id: other.id,
      name: other.name,
      avatar: other.avatar || "",
      role: (isInstructor ? "learner" : professionalRole) as ConversationRole,
      presence: toPresence(other.lastActiveAt),
    },
    context,
    contexts,
    course: { id: context.id, title: context.title, slug: context.slug, image: context.image },
    lastReadAt:
      (isInstructor
        ? conversation.instructorLastReadAt
        : conversation.learnerLastReadAt
      )?.toISOString() || null,
  };
}

export interface ChatAttachment {
  url: string;
  name: string;
  type: string;
  size: number;
}

export interface ChatQuoteView {
  id: string;
  title: string;
  targetType: "course" | "product";
  targetId: string;
  slug: string;
  originalMinor: number;
  finalMinor: number;
  currency: string;
  status: string;
  paidAt: string | null;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  /** text | quote | system */
  kind: string;
  attachment: ChatAttachment | null;
  quote: ChatQuoteView | null;
  createdAt: string;
  readAt: string | null;
  mine: boolean;
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_ATTACHMENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "application/pdf",
]);

/** Normalise + valide une pièce jointe (image ou PDF issu de notre stockage). */
export function normalizeAttachment(raw: unknown): ChatAttachment | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const url = String(value.url || "").trim();
  if (!/^https?:\/\//i.test(url) || url.length > 1000) {
    throw new AppError(400, "INVALID_ATTACHMENT", "Pièce jointe invalide.");
  }
  const type = String(value.type || "").toLowerCase();
  if (!ALLOWED_ATTACHMENT_TYPES.has(type)) {
    throw new AppError(400, "ATTACHMENT_TYPE", "Format de pièce jointe non accepté (image ou PDF).");
  }
  const size = Math.max(0, Math.floor(Number(value.size) || 0));
  if (size > MAX_ATTACHMENT_BYTES) {
    throw new AppError(400, "ATTACHMENT_TOO_LARGE", "Pièce jointe trop volumineuse (10 Mo max).");
  }
  return {
    url,
    name: String(value.name || "fichier").slice(0, 180),
    type,
    size,
  };
}

/** Messages d'une conversation (pagination par curseur `before`). */
export async function listMessages(
  userId: string,
  conversationId: string,
  options: { before?: string; limit?: number } = {}
): Promise<{ messages: ChatMessage[]; hasMore: boolean }> {
  const { conversation } = await loadConversationForUser(userId, conversationId);
  const limit = Math.min(Math.max(Number(options.limit) || 30, 1), 60);

  const rows = await prisma.message.findMany({
    where: {
      conversationId: conversation.id,
      ...(options.before && isUuid(options.before)
        ? { createdAt: { lt: new Date(options.before) } }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit + 1,
    select: {
      id: true,
      conversationId: true,
      senderId: true,
      body: true,
      kind: true,
      attachmentUrl: true,
      attachmentName: true,
      attachmentType: true,
      attachmentSize: true,
      quoteId: true,
      createdAt: true,
      readAt: true,
    },
  });

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).reverse();

  // Devis rattachés (une seule requête pour toute la page).
  const quoteIds = page.map((row) => row.quoteId).filter((id): id is string => !!id);
  const quotes = quoteIds.length
    ? await prisma.chatQuote.findMany({ where: { id: { in: quoteIds } } })
    : [];
  const quotesById = new Map(quotes.map((quote) => [quote.id, quote]));

  return {
    messages: page.map((row) => ({
      id: row.id,
      conversationId: row.conversationId,
      senderId: row.senderId,
      body: row.body,
      kind: row.kind || "text",
      attachment: row.attachmentUrl
        ? {
            url: row.attachmentUrl,
            name: row.attachmentName,
            type: row.attachmentType,
            size: row.attachmentSize,
          }
        : null,
      quote: row.quoteId ? toQuoteView(quotesById.get(row.quoteId) || null) : null,
      createdAt: row.createdAt.toISOString(),
      readAt: row.readAt ? row.readAt.toISOString() : null,
      mine: row.senderId === userId,
    })),
    hasMore,
  };
}

/**
 * Envoie un message. Contrôles : participant, compte actif, droit d'accès
 * de l'apprenant, longueur, anti-doublon (même message < 10 s), notification
 * de l'autre participant (aucune limite : chaque message notifie).
 */
export async function sendMessage(
  userId: string,
  conversationId: string,
  rawBody: unknown,
  rawAttachment?: unknown
): Promise<ChatMessage> {
  const body = String(rawBody ?? "").trim();
  const attachment = normalizeAttachment(rawAttachment);
  if (!body && !attachment) throw new AppError(400, "EMPTY_MESSAGE", "Le message est vide.");
  if (body.length > MAX_MESSAGE_LENGTH) {
    throw new AppError(
      400,
      "MESSAGE_TOO_LONG",
      `Message limité à ${MAX_MESSAGE_LENGTH} caractères.`
    );
  }

  const { conversation, isLearner, isInstructor } = await loadConversationForUser(
    userId,
    conversationId
  );
  await assertMessagingAllowed(userId);
  await touchPresence(userId);

  if (!isLearner && !isInstructor) {
    throw new AppError(403, "CONVERSATION_FORBIDDEN", "Cette conversation ne vous appartient pas.");
  }

  // Anti-doublon : même expéditeur + même contenu dans les 10 dernières secondes.
  // (Une pièce jointe n'entre pas dans cette règle : chaque fichier est unique.)
  const duplicate = attachment
    ? null
    : await prisma.message.findFirst({
        where: { conversationId: conversation.id, senderId: userId, body },
        orderBy: { createdAt: "desc" },
        select: { id: true, conversationId: true, createdAt: true, readAt: true },
      });
  if (duplicate && Date.now() - duplicate.createdAt.getTime() < DUPLICATE_WINDOW_MS) {
    return {
      id: duplicate.id,
      conversationId: duplicate.conversationId,
      senderId: userId,
      body,
      kind: "text",
      attachment: null,
      quote: null,
      createdAt: duplicate.createdAt.toISOString(),
      readAt: duplicate.readAt ? duplicate.readAt.toISOString() : null,
      mine: true,
    };
  }

  const now = new Date();
  const message = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      senderId: userId,
      body,
      attachmentUrl: attachment?.url || "",
      attachmentName: attachment?.name || "",
      attachmentType: attachment?.type || "",
      attachmentSize: attachment?.size || 0,
    },
    select: { id: true, conversationId: true, createdAt: true },
  });

  const preview = body || (attachment ? `📎 ${attachment.name}` : "Nouveau message");
  await prisma.conversation.update({
    where: { id: conversation.id },
    data: {
      lastMessageAt: now,
      lastMessagePreview: preview.slice(0, 140),
      ...(isLearner ? { learnerLastReadAt: now } : { instructorLastReadAt: now }),
    },
  });

  // ---- Notification de l'autre participant ----
  // Aucune limite : CHAQUE message notifie le destinataire (in-app + push).
  // (Le doublon strict d'un même message < 10 s est déjà filtré plus haut.)
  const recipientId = isInstructor ? conversation.learnerId : conversation.instructorId;
  const linkTab = `messages:${conversation.id}`;
  try {
    const contextLabel = conversation.course
      ? conversation.course.title
      : conversation.product?.title || "Produit numérique";
    const isVendorThread = !conversation.courseId;
    await notifyUser(recipientId, {
      title: isInstructor
        ? "Nouveau message d'un membre"
        : isVendorThread
          ? "Nouveau message de votre vendeur"
          : "Nouveau message de votre formateur",
      message: `${contextLabel} — ${(body || preview).slice(0, 120)}`,
      type: "info",
      linkTab,
    });
  } catch {
    // Best-effort : un échec de notification ne bloque jamais l'envoi.
  }

  return {
    id: message.id,
    conversationId: message.conversationId,
    senderId: userId,
    body,
    kind: "text",
    attachment,
    quote: null,
    createdAt: message.createdAt.toISOString(),
    readAt: null,
    mine: true,
  };
}

/** Marque la conversation comme lue (curseur lu + accusés de lecture). */
export async function markConversationRead(userId: string, conversationId: string) {
  const { conversation, isInstructor } = await loadConversationForUser(userId, conversationId);
  const now = new Date();
  await prisma.$transaction([
    prisma.conversation.update({
      where: { id: conversation.id },
      data: isInstructor ? { instructorLastReadAt: now } : { learnerLastReadAt: now },
    }),
    prisma.message.updateMany({
      where: { conversationId: conversation.id, senderId: { not: userId }, readAt: null },
      data: { readAt: now },
    }),
  ]);
  return { success: true, readAt: now.toISOString() };
}

export async function setConversationArchived(
  userId: string,
  conversationId: string,
  archived: boolean
) {
  const { conversation, isInstructor } = await loadConversationForUser(userId, conversationId);
  await prisma.conversation.update({
    where: { id: conversation.id },
    data: isInstructor
      ? { archivedByInstructor: !!archived }
      : { archivedByLearner: !!archived },
  });
  return { success: true, archived: !!archived };
}

/** Total des messages non lus (badge) + répartition par rôle. */
export async function unreadSummary(userId: string) {
  const conversations = await listConversations(userId, { role: "all" });
  const total = conversations.reduce((sum, item) => sum + item.unread, 0);
  const asLearner = conversations
    .filter((item) => item.role === "learner")
    .reduce((sum, item) => sum + item.unread, 0);
  const asInstructor = conversations
    .filter((item) => item.role === "instructor")
    .reduce((sum, item) => sum + item.unread, 0);
  const asVendor = conversations
    .filter((item) => item.role === "vendor")
    .reduce((sum, item) => sum + item.unread, 0);

  await touchPresence(userId);

  return {
    total,
    asLearner,
    asInstructor,
    asVendor,
    asProfessional: asInstructor + asVendor,
    byConversation: conversations
      .filter((item) => item.unread > 0)
      .map((item) => ({ conversationId: item.id, unread: item.unread })),
  };
}

/**
 * Signale un message abusif. L'extrait est figé dans le signalement :
 * les administrateurs ne consultent jamais toute la messagerie privée.
 */
export async function reportMessage(
  userId: string,
  messageId: string,
  raw: { reason?: unknown; details?: unknown }
) {
  const id = requireUuid(messageId, "Message invalide.");
  const message = await prisma.message.findUnique({
    where: { id },
    select: { id: true, conversationId: true, senderId: true, body: true },
  });
  if (!message) throw new AppError(404, "MESSAGE_NOT_FOUND", "Message introuvable.");

  // L'auteur du signalement doit être membre de la conversation.
  await loadConversationForUser(userId, message.conversationId);

  const reason = String(raw.reason || "other").trim().slice(0, 60);
  const details = String(raw.details || "").trim().slice(0, 500);

  const existing = await prisma.contentReport.findFirst({
    where: {
      targetType: "message",
      targetId: message.id,
      reporterId: userId,
      status: "open",
    },
    select: { id: true },
  });
  if (existing) return { success: true, reportId: existing.id, duplicate: true };

  const report = await prisma.contentReport.create({
    data: {
      targetType: "message",
      targetId: message.id,
      reporterId: userId,
      reason,
      details,
      excerpt: message.body.slice(0, 220),
    },
    select: { id: true },
  });
  return { success: true, reportId: report.id, duplicate: false };
}

// ============================================================
// DEVIS / FACTURES ÉCHANGÉS DANS LE CHAT
// ============================================================

function toQuoteView(
  quote: {
    id: string;
    title: string;
    targetType: string;
    targetId: string;
    originalMinor: number;
    finalMinor: number;
    currency: string;
    status: string;
    paidAt: Date | null;
  } | null
): ChatQuoteView | null {
  if (!quote) return null;
  return {
    id: quote.id,
    title: quote.title,
    targetType: quote.targetType === "product" ? "product" : "course",
    targetId: quote.targetId,
    slug: "",
    originalMinor: quote.originalMinor,
    finalMinor: quote.finalMinor,
    currency: quote.currency,
    status: quote.status,
    paidAt: quote.paidAt ? quote.paidAt.toISOString() : null,
  };
}

/**
 * Le professionnel du fil (formateur ou vendeur) établit un devis sur une
 * formation ou un produit qu'il possède, avec une réduction éventuelle.
 * Le devis est publié comme message ; le client le règle sur la plateforme
 * (le paiement accorde l'accès au contenu, comme un achat classique).
 */
export async function createChatQuote(
  userId: string,
  conversationId: string,
  raw: {
    targetType?: unknown;
    targetId?: unknown;
    discountPercent?: unknown;
    finalPriceUsd?: unknown;
  }
): Promise<{ quote: ChatQuoteView; messageId: string }> {
  const { conversation, isInstructor } = await loadConversationForUser(userId, conversationId);
  await assertMessagingAllowed(userId);
  if (!isInstructor) {
    throw new AppError(403, "NOT_PROFESSIONAL", "Seul le formateur ou le vendeur peut établir un devis.");
  }
  await touchPresence(userId);

  const targetType = String(raw.targetType || "course") === "product" ? "product" : "course";
  const targetId = requireUuid(raw.targetId, "Contenu du devis invalide.");

  let title = "";
  let originalMinor = 0;

  if (targetType === "course") {
    const course = await prisma.course.findUnique({
      where: { id: targetId },
      select: {
        id: true,
        title: true,
        slug: true,
        price: true,
        instructorId: true,
        centerId: true,
        center: { select: { ownerId: true } },
      },
    });
    if (!course) throw new AppError(404, "COURSE_NOT_FOUND", "Formation introuvable.");
    if (instructorOfCourse(course) !== userId) {
      throw new AppError(403, "NOT_OWNER", "Cette formation ne vous appartient pas.");
    }
    const policy=await prisma.platformConfig.findUnique({where:{key:"academy:policy:"+course.id},select:{value:true}});
    if((policy?.value as {baseAvailable?:boolean}|null)?.baseAvailable===false)throw new AppError(409,"LIVE_ONLY_COURSE","Proposez les créneaux accompagnés sur la fiche formation.");
    title = course.title;
    originalMinor = toMinorUnits(course.price, "USD");
  } else {
    const product = await loadProduct(targetId);
    const vendorId = await vendorOfProduct(product);
    if (vendorId !== userId) {
      throw new AppError(403, "NOT_OWNER", "Ce produit ne vous appartient pas.");
    }
    const priceRow = await prisma.product.findUnique({
      where: { id: product.id },
      select: { price: true },
    });
    title = product.title;
    originalMinor = toMinorUnits(priceRow?.price || 0, "USD");
  }

  if (originalMinor <= 0) {
    throw new AppError(409, "FREE_CONTENT", "Ce contenu est gratuit : aucun devis nécessaire.");
  }

  let finalMinor = originalMinor;
  if (raw.finalPriceUsd !== undefined && raw.finalPriceUsd !== null && raw.finalPriceUsd !== "") {
    finalMinor = toMinorUnits(Number(raw.finalPriceUsd) || 0, "USD");
  } else if (raw.discountPercent !== undefined && raw.discountPercent !== null && raw.discountPercent !== "") {
    const percent = Math.floor(Number(raw.discountPercent));
    if (!Number.isFinite(percent) || percent < 0 || percent > 90) {
      throw new AppError(400, "INVALID_DISCOUNT", "Réduction entre 0 et 90 % uniquement.");
    }
    finalMinor = Math.round((originalMinor * (100 - percent)) / 100);
  }
  if (finalMinor < 0 || finalMinor > originalMinor) {
    throw new AppError(400, "INVALID_PRICE", "Montant du devis invalide.");
  }

  const buyerId = conversation.learnerId;
  const now = new Date();

  const quote = await prisma.chatQuote.create({
    data: {
      conversationId: conversation.id,
      sellerId: userId,
      buyerId,
      targetType,
      targetId,
      title,
      currency: "USD",
      originalMinor,
      finalMinor,
      status: "pending",
    },
  });

  const message = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      senderId: userId,
      body: `Devis — ${title}`,
      kind: "quote",
      quoteId: quote.id,
    },
    select: { id: true },
  });

  await prisma.conversation.update({
    where: { id: conversation.id },
    data: {
      lastMessageAt: now,
      lastMessagePreview: `Devis — ${title}`.slice(0, 140),
      instructorLastReadAt: now,
    },
  });

  try {
    await notifyUser(buyerId, {
      title: "Nouveau devis reçu",
      message: `${title} — un devis vous a été envoyé dans la messagerie.`,
      type: "info",
      linkTab: `messages:${conversation.id}`,
    });
  } catch {
    // Best-effort
  }

  return { quote: toQuoteView(quote)!, messageId: message.id };
}

// ============================================================
// SIGNALEMENT D'UNE CONVERSATION (avec captures d'écran)
// ============================================================

export async function reportConversation(
  userId: string,
  conversationId: string,
  raw: { reason?: unknown; details?: unknown; attachments?: unknown }
) {
  const { conversation } = await loadConversationForUser(userId, conversationId);
  await assertMessagingAllowed(userId);

  const reason = String(raw.reason || "other").trim().slice(0, 60);
  const details = String(raw.details || "").trim().slice(0, 2000);
  const attachments = Array.isArray(raw.attachments)
    ? (raw.attachments as unknown[])
        .map((value) => String(value || "").trim())
        .filter((value) => /^https?:\/\//i.test(value) && value.length <= 1000)
        .slice(0, 6)
    : [];

  const existing = await prisma.contentReport.findFirst({
    where: {
      targetType: "conversation",
      targetId: conversation.id,
      reporterId: userId,
      status: "open",
    },
    select: { id: true },
  });
  if (existing) return { success: true, reportId: existing.id, duplicate: true };

  const lastMessages = await prisma.message.findMany({
    where: { conversationId: conversation.id },
    orderBy: { createdAt: "desc" },
    take: 6,
    select: { senderId: true, body: true, attachmentName: true },
  });
  const contextTitle = conversation.course?.title || conversation.product?.title || "Conversation";
  const excerpt =
    `${contextTitle} — ` +
    lastMessages
      .reverse()
      .map(
        (m) =>
          `${m.senderId === userId ? "Plaignant" : "Autre"}: ${(m.body || m.attachmentName || "[pièce jointe]").slice(0, 90)}`
      )
      .join(" | ");

  const report = await prisma.contentReport.create({
    data: {
      targetType: "conversation",
      targetId: conversation.id,
      reporterId: userId,
      reason,
      details,
      excerpt: excerpt.slice(0, 1000),
      attachments: attachments as never,
    },
    select: { id: true },
  });
  return { success: true, reportId: report.id, duplicate: false };
}

// ============================================================
// CONTEXTE ACHETÉ (bandeau « accès au contenu » dans le chat)
// ============================================================

export interface ChatPurchase {
  targetType: "course" | "product";
  targetId: string;
  title: string;
  slug: string;
  paidMinor: number | null;
  currency: string;
  paidAt: string | null;
}

/**
 * Tous les contenus achetés dans cette conversation (devis payés OU droits
 * d'accès actifs). Un même chat peut ainsi porter plusieurs achats.
 */
export async function getConversationPurchases(
  userId: string,
  conversationId: string
): Promise<ChatPurchase[]> {
  const { conversation } = await loadConversationForUser(userId, conversationId);
  // Le bandeau « achat » concernce le client (pas le professionnel).
  if (conversation.learnerId !== userId) return [];

  const subjectRows = await prisma.conversationContext.findMany({
    where: { conversationId: conversation.id },
    orderBy: { createdAt: "asc" },
    select: { kind: true, targetId: true, title: true },
  });
  const subjects: Array<{ kind: string; targetId: string; title: string }> = [...subjectRows];
  if (subjects.length === 0) {
    const kind = conversation.courseId ? "course" : "product";
    const targetId = conversation.course?.id || conversation.product?.id || "";
    if (targetId) {
      subjects.push({
        kind,
        targetId,
        title: conversation.course?.title || conversation.product?.title || "",
      });
    }
  }

  const paidQuotes = await prisma.chatQuote.findMany({
    where: { conversationId: conversation.id, status: "paid" },
    orderBy: { paidAt: "desc" },
  });

  const courseIds = subjects.filter((s) => s.kind !== "product").map((s) => s.targetId);
  const productIds = subjects.filter((s) => s.kind === "product").map((s) => s.targetId);
  const [courseRows, productRows] = await Promise.all([
    courseIds.length
      ? prisma.course.findMany({ where: { id: { in: courseIds } }, select: { id: true, slug: true } })
      : Promise.resolve([] as Array<{ id: string; slug: string }>),
    productIds.length
      ? prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, slug: true } })
      : Promise.resolve([] as Array<{ id: string; slug: string }>),
  ]);
  const slugOf = (kind: "course" | "product", id: string) =>
    kind === "product"
      ? productRows.find((p) => p.id === id)?.slug || ""
      : courseRows.find((c) => c.id === id)?.slug || "";

  const results: ChatPurchase[] = [];
  const seen = new Set<string>();

  const push = (
    kind: "course" | "product",
    targetId: string,
    title: string,
    quote?: (typeof paidQuotes)[number]
  ) => {
    const key = `${kind}:${targetId}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      targetType: kind,
      targetId,
      title: quote?.title || title,
      slug: slugOf(kind, targetId),
      paidMinor: quote ? quote.finalMinor : null,
      currency: quote?.currency || "USD",
      paidAt: quote?.paidAt ? quote.paidAt.toISOString() : null,
    });
  };

  for (const subject of subjects) {
    const kind: "course" | "product" = subject.kind === "product" ? "product" : "course";
    const quote = paidQuotes.find(
      (q) => (q.targetType === "product" ? "product" : "course") === kind && q.targetId === subject.targetId
    );
    if (quote) {
      push(kind, subject.targetId, subject.title, quote);
      continue;
    }
    const entitled = await hasEntitlement(userId, kind, subject.targetId).catch(() => false);
    if (entitled) push(kind, subject.targetId, subject.title);
  }

  // Devis payés sur un contenu qui n'est plus dans les sujets (cas ancien).
  for (const quote of paidQuotes) {
    push(quote.targetType === "product" ? "product" : "course", quote.targetId, quote.title, quote);
  }

  results.sort((a, b) => Date.parse(b.paidAt || "0") - Date.parse(a.paidAt || "0"));
  return results;
}

/** Premier achat de la conversation (compatibilité). */
export async function getConversationPurchase(
  userId: string,
  conversationId: string
): Promise<ChatPurchase | null> {
  const list = await getConversationPurchases(userId, conversationId);
  return list[0] || null;
}

// ============================================================
// INSPECTION ADMINISTRATEUR (modération encadrée)
// ============================================================

/**
 * Lecture d'une conversation par la MODÉRATION à partir d'un signalement.
 * Aucune route publique n'expose ces données : l'appelant doit avoir vérifié
 * le rôle administrateur et journalisé l'accès.
 */
export async function getConversationForModeration(conversationId: string) {
  const id = requireUuid(conversationId, "Conversation invalide.");
  const conversation = await prisma.conversation.findUnique({
    where: { id },
    select: {
      id: true,
      courseId: true,
      productId: true,
      learnerId: true,
      instructorId: true,
      createdAt: true,
      course: { select: { id: true, title: true, slug: true } },
      product: { select: { id: true, title: true, slug: true } },
      learner: { select: { id: true, name: true, email: true } },
      instructor: { select: { id: true, name: true, email: true } },
    },
  });
  if (!conversation) throw new AppError(404, "CONVERSATION_NOT_FOUND", "Conversation introuvable.");

  const messages = await prisma.message.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: {
      id: true,
      senderId: true,
      body: true,
      kind: true,
      attachmentUrl: true,
      attachmentName: true,
      createdAt: true,
      readAt: true,
    },
  });

  return { conversation, messages };
}



