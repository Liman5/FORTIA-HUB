// ============================================================
// FORTIA HUB — MESSAGERIE PÉDAGOGIQUE PRIVÉE
// ------------------------------------------------------------
// • Une conversation = (formation, apprenant, formateur) — unique.
// • L'apprenant doit posséder un DROIT D'ACCÈS VALIDE (entitlement
//   ou commande payée) pour écrire. Droit révoqué → lecture seule.
// • Le formateur est TOUJOURS le propriétaire de la formation.
// • Aucune donnée n'est acceptée du client sans vérification serveur.
// ============================================================

import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/server/errors";
import { hasEntitlement } from "@/lib/modules/payments/entitlements";
import { notifyUser } from "@/lib/services/notifyUser";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MESSAGE_LENGTH = 2000;
const DUPLICATE_WINDOW_MS = 10_000;
const NOTIFY_COOLDOWN_MS = 120_000;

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
  try {
    if (await hasEntitlement(userId, "course", courseId)) return true;
  } catch {
    // Repli ci-dessous
  }
  const paidOrder = await prisma.marketplaceOrder.findFirst({
    where: {
      buyerUserId: userId,
      status: "Paye",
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
 * Crée (ou retourne) la conversation d'un apprenant avec le formateur de la
 * formation. Refusé si l'apprenant n'a pas de droit d'accès valide.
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

  const allowed = await hasCourseAccess(userId, course.id);
  if (!allowed) {
    throw new AppError(
      403,
      "COURSE_NOT_OWNED",
      "La messagerie pédagogique est réservée aux apprenants de cette formation."
    );
  }

  const conversation = await prisma.conversation.upsert({
    where: {
      courseId_learnerId_instructorId: {
        courseId: course.id,
        learnerId: userId,
        instructorId,
      },
    },
    create: { courseId: course.id, learnerId: userId, instructorId },
    update: { updatedAt: new Date() },
    select: { id: true },
  });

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
      learnerId: true,
      instructorId: true,
      learnerLastReadAt: true,
      instructorLastReadAt: true,
      archivedByLearner: true,
      archivedByInstructor: true,
      course: { select: { id: true, title: true, slug: true, image: true } },
      learner: { select: { id: true, name: true, avatar: true } },
      instructor: { select: { id: true, name: true, avatar: true } },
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

export interface ConversationListItem {
  id: string;
  role: "learner" | "instructor";
  other: { id: string; name: string; avatar: string; role: "learner" | "instructor" };
  course: { id: string; title: string; slug: string; image: string };
  lastMessageAt: string | null;
  lastMessagePreview: string;
  unread: number;
  archived: boolean;
}

/** Conversations de l'utilisateur (apprenant et/ou formateur). */
export async function listConversations(
  userId: string,
  options: { role?: "learner" | "instructor" | "all"; archived?: boolean } = {}
): Promise<ConversationListItem[]> {
  const role = options.role || "all";
  const where =
    role === "learner"
      ? { learnerId: userId }
      : role === "instructor"
        ? { instructorId: userId }
        : { OR: [{ learnerId: userId }, { instructorId: userId }] };

  const rows = await prisma.conversation.findMany({
    where,
    orderBy: [{ lastMessageAt: "desc" }, { createdAt: "desc" }],
    take: 60,
    select: {
      id: true,
      courseId: true,
      learnerId: true,
      instructorId: true,
      lastMessageAt: true,
      lastMessagePreview: true,
      learnerLastReadAt: true,
      instructorLastReadAt: true,
      archivedByLearner: true,
      archivedByInstructor: true,
      course: { select: { id: true, title: true, slug: true, image: true } },
      learner: { select: { id: true, name: true, avatar: true } },
      instructor: { select: { id: true, name: true, avatar: true } },
    },
  });

  const items: ConversationListItem[] = [];
  for (const row of rows) {
    const isInstructor = row.instructorId === userId;
    const archived = isInstructor ? row.archivedByInstructor : row.archivedByLearner;
    if (archived !== (options.archived ?? false)) continue;

    const since = isInstructor ? row.instructorLastReadAt : row.learnerLastReadAt;
    const unread = await prisma.message.count({
      where: {
        conversationId: row.id,
        senderId: { not: userId },
        ...(since ? { createdAt: { gt: since } } : {}),
      },
    });

    const other = isInstructor ? row.learner : row.instructor;
    items.push({
      id: row.id,
      role: isInstructor ? "instructor" : "learner",
      other: {
        id: other.id,
        name: other.name,
        avatar: other.avatar || "",
        role: isInstructor ? "learner" : "instructor",
      },
      course: row.course,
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

/** Détail d'une conversation (participants + infos d'affichage). */
export async function getConversationDetail(userId: string, conversationId: string) {
  const { conversation, isLearner, isInstructor } = await loadConversationForUser(
    userId,
    conversationId
  );
  const other = isLearner ? conversation.instructor : conversation.learner;
  return {
    id: conversation.id,
    role: (isInstructor ? "instructor" : "learner") as "learner" | "instructor",
    other: {
      id: other.id,
      name: other.name,
      avatar: other.avatar || "",
      role: (isInstructor ? "learner" : "instructor") as "learner" | "instructor",
    },
    course: conversation.course,
    lastReadAt:
      (isInstructor
        ? conversation.instructorLastReadAt
        : conversation.learnerLastReadAt
      )?.toISOString() || null,
  };
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: string;
  readAt: string | null;
  mine: boolean;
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
      createdAt: true,
      readAt: true,
    },
  });

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).reverse();
  return {
    messages: page.map((row) => ({
      id: row.id,
      conversationId: row.conversationId,
      senderId: row.senderId,
      body: row.body,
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
 * de l'autre participant (anti-rafale : 1 notification / 2 min / conversation).
 */
export async function sendMessage(
  userId: string,
  conversationId: string,
  rawBody: unknown
): Promise<ChatMessage> {
  const body = String(rawBody ?? "").trim();
  if (!body) throw new AppError(400, "EMPTY_MESSAGE", "Le message est vide.");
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

  // L'apprenant doit toujours disposer d'un droit d'accès valide pour écrire.
  if (isLearner) {
    const allowed = await hasCourseAccess(userId, conversation.courseId);
    if (!allowed) {
      throw new AppError(
        403,
        "COURSE_ACCESS_REVOKED",
        "Votre accès à cette formation n'est plus actif : messagerie en lecture seule."
      );
    }
  }
  if (!isLearner && !isInstructor) {
    throw new AppError(403, "CONVERSATION_FORBIDDEN", "Cette conversation ne vous appartient pas.");
  }

  // Anti-doublon : même expéditeur + même contenu dans les 10 dernières secondes.
  const duplicate = await prisma.message.findFirst({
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
      createdAt: duplicate.createdAt.toISOString(),
      readAt: duplicate.readAt ? duplicate.readAt.toISOString() : null,
      mine: true,
    };
  }

  const now = new Date();
  const message = await prisma.message.create({
    data: { conversationId: conversation.id, senderId: userId, body },
    select: { id: true, conversationId: true, createdAt: true },
  });

  await prisma.conversation.update({
    where: { id: conversation.id },
    data: {
      lastMessageAt: now,
      lastMessagePreview: body.slice(0, 140),
      ...(isLearner ? { learnerLastReadAt: now } : { instructorLastReadAt: now }),
    },
  });

  // ---- Notification de l'autre participant (anti-rafale) ----
  const recipientId = isInstructor ? conversation.learnerId : conversation.instructorId;
  const linkTab = `messages:${conversation.id}`;
  try {
    const recent = await prisma.notification.findFirst({
      where: {
        userId: recipientId,
        linkTab,
        createdAt: { gt: new Date(Date.now() - NOTIFY_COOLDOWN_MS) },
      },
      select: { id: true },
    });
    if (!recent) {
      await notifyUser(recipientId, {
        title: isInstructor
          ? "Nouveau message d'un apprenant"
          : "Nouveau message de votre formateur",
        message: `${conversation.course.title} — ${body.slice(0, 120)}`,
        type: "info",
        linkTab,
      });
    }
  } catch {
    // Best-effort : un échec de notification ne bloque jamais l'envoi.
  }

  return {
    id: message.id,
    conversationId: message.conversationId,
    senderId: userId,
    body,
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

/** Total des messages non lus (badge). */
export async function unreadSummary(userId: string) {
  const conversations = await listConversations(userId, { role: "all" });
  const total = conversations.reduce((sum, item) => sum + item.unread, 0);
  return {
    total,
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



