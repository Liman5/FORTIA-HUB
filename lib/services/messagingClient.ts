"use client";
import { activeOfflineOwner } from "./offlineSession";
import { saveOfflineSnapshot, removeOfflineSnapshot, offlineText, offlineId, type LocalConversation, type LocalMessage } from "./offlineSnapshots";

// ============================================================
// FORTIA HUB — CLIENT FRONTEND DE LA MESSAGERIE PÉDAGOGIQUE
// ------------------------------------------------------------
// Toutes les règles d'accès restent côté serveur : ce client ne fait
// que transporter les requêtes de l'interface.
// ============================================================

export type ConversationRole = "learner" | "instructor" | "vendor";

export interface ChatPresence {
  online: boolean;
  lastSeenAt: string | null;
}

export interface ConversationContext {
  kind: "course" | "product" | "direct";
  id: string;
  title: string;
  slug: string;
  image: string;
}

export interface ConversationListEntry {
  id: string;
  role: ConversationRole;
  other: {
    id: string;
    name: string;
    avatar: string;
    role: ConversationRole;
    presence?: ChatPresence;
  };
  context?: ConversationContext;
  course: { id: string; title: string; slug: string; image: string };
  lastMessageAt: string | null;
  lastMessagePreview: string;
  unread: number;
  archived: boolean;
}

export interface ConversationDetail {
  id: string;
  role: ConversationRole;
  other: {
    id: string;
    name: string;
    avatar: string;
    role: ConversationRole;
    presence?: ChatPresence;
  };
  context?: ConversationContext;
  /** Tous les sujets rattachés au fil (formations / produits). */
  contexts?: Array<{ kind: "course" | "product" | "direct"; id: string; title: string; slug: string }>;
  course: { id: string; title: string; slug: string; image: string };
  lastReadAt: string | null;
}

export interface ChatAttachmentItem {
  url: string;
  name: string;
  type: string;
  size: number;
}

export interface ChatQuoteItem {
  id: string;
  title: string;
  targetType: "course" | "product";
  targetId: string;
  originalMinor: number;
  finalMinor: number;
  currency: string;
  status: string;
  paidAt: string | null;
}

export interface ChatPurchaseItem {
  targetType: "course" | "product";
  targetId: string;
  title: string;
  slug: string;
  paidMinor: number | null;
  currency: string;
  paidAt: string | null;
}

export interface ChatMessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  kind?: string;
  attachment?: ChatAttachmentItem | null;
  quote?: ChatQuoteItem | null;
  createdAt: string;
  readAt: string | null;
  mine: boolean;
}

async function readJson(response: Response): Promise<Record<string, any> | null> {
  return response.json().catch(() => null);
}

function errorOf(json: Record<string, any> | null, fallback: string): string {
  return String(json?.error || json?.message || fallback);
}

export async function fetchConversations(options: {
  role?: ConversationRole | "professional" | "all";
  archived?: boolean;
} = {}): Promise<{ success: boolean; conversations: ConversationListEntry[]; error?: string }> {
  try {
    const owner=activeOfflineOwner();
    const scope=options.archived?"conversations:archived":"conversations";
    const fullList=!options.role||options.role==="all";
    const params = new URLSearchParams();
    if (options.role) params.set("role", options.role);
    if (options.archived) params.set("archived", "1");
    const response = await fetch(`/api/messages/conversations?${params.toString()}`, {
      cache: "no-store",
    });
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      if(owner && fullList && [401,403].includes(response.status)) void removeOfflineSnapshot(owner,scope);
      return { success: false, conversations: [], error: errorOf(json, "Conversations indisponibles.") };
    }
    if(owner&&json?.data?.owner!==owner){void removeOfflineSnapshot(owner,scope);return {success:false,conversations:[],error:"Session modifiée."};}
    const conversations=Array.isArray(json?.data?.conversations)?json.data.conversations:[];
    if(owner&&fullList&&activeOfflineOwner()===owner&&json?.data?.owner===owner) void saveOfflineSnapshot(owner,scope,conversations.slice(0,100).map((c:ConversationListEntry):LocalConversation=>({id:offlineId(c.id),name:offlineText(c.other?.name,100),preview:offlineText(c.lastMessagePreview,240),date:offlineText(c.lastMessageAt,50)})).filter((c:LocalConversation)=>c.id));
    return { success: true, conversations };
  } catch {
    return { success: false, conversations: [], error: "Connexion impossible." };
  }
}

/** Ouvre (ou retrouve) la conversation pédagogique d'une formation achetée. */
export async function openCourseConversation(
  courseId: string
): Promise<{ success: boolean; conversationId?: string; error?: string }> {
  try {
    const response = await fetch("/api/messages/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId }),
    });
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return { success: false, error: errorOf(json, "Messagerie indisponible.") };
    }
    return { success: true, conversationId: String(json.conversationId || "") };
  } catch {
    return { success: false, error: "Connexion impossible." };
  }
}

/** Ouvre (ou retrouve) une discussion DIRECTE avec un membre (freelance, prestataire…). */
export async function openDirectConversation(
  userId: string
): Promise<{ success: boolean; conversationId?: string; error?: string }> {
  try {
    const response = await fetch("/api/messages/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    });
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return { success: false, error: errorOf(json, "Messagerie indisponible.") };
    }
    return { success: true, conversationId: String(json.conversationId || "") };
  } catch {
    return { success: false, error: "Connexion impossible." };
  }
}

/** Ouvre (ou retrouve) la conversation avec le vendeur d'un produit numérique. */
export async function openProductConversation(
  productId: string
): Promise<{ success: boolean; conversationId?: string; error?: string }> {
  try {
    const response = await fetch("/api/messages/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId }),
    });
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return { success: false, error: errorOf(json, "Messagerie indisponible.") };
    }
    return { success: true, conversationId: String(json.conversationId || "") };
  } catch {
    return { success: false, error: "Connexion impossible." };
  }
}

/** Battement de cœur de présence (« en ligne » dans la messagerie). */
export async function pingPresence(): Promise<void> {
  await fetch("/api/presence", { method: "POST" }).catch(() => null);
}

export async function fetchConversationDetail(
  conversationId: string
): Promise<{
  success: boolean;
  conversation?: ConversationDetail;
  purchases?: ChatPurchaseItem[];
  purchase?: ChatPurchaseItem | null;
  error?: string;
}> {
  try {
    const response = await fetch(
      `/api/messages/conversations/${encodeURIComponent(conversationId)}`,
      { cache: "no-store" }
    );
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return { success: false, error: errorOf(json, "Conversation indisponible.") };
    }
    return {
      success: true,
      conversation: json.data.conversation,
      purchases: Array.isArray(json.data.purchases) ? json.data.purchases : [],
      purchase: json.data.purchase || null,
    };
  } catch {
    return { success: false, error: "Connexion impossible." };
  }
}

export async function fetchMessages(
  conversationId: string,
  options: { before?: string; limit?: number } = {}
): Promise<{ success: boolean; messages: ChatMessageItem[]; hasMore: boolean; error?: string }> {
  try {
    const owner=activeOfflineOwner(),scope="messages:"+offlineId(conversationId);
    const params = new URLSearchParams();
    if (options.before) params.set("before", options.before);
    if (options.limit) params.set("limit", String(options.limit));
    const response = await fetch(
      `/api/messages/conversations/${encodeURIComponent(conversationId)}/messages?${params.toString()}`,
      { cache: "no-store" }
    );
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      if(owner && [401,403,404].includes(response.status)) void removeOfflineSnapshot(owner,scope);
      return { success: false, messages: [], hasMore: false, error: errorOf(json, "Messages indisponibles.") };
    }
    if(owner&&json?.data?.owner!==owner){void removeOfflineSnapshot(owner,scope);return {success:false,messages:[],hasMore:false,error:"Session modifiée."};}
    const messages=Array.isArray(json?.data?.messages)?json.data.messages:[];
    if(owner&&offlineId(conversationId)&&!options.before&&activeOfflineOwner()===owner&&json?.data?.owner===owner) void saveOfflineSnapshot(owner,scope,messages.slice(-80).map((m:ChatMessageItem):LocalMessage=>({id:offlineId(m.id),body:offlineText(m.body,3000),mine:m.mine===true,date:offlineText(m.createdAt,50),attachment:offlineText(m.attachment?.name,140)})).filter((m:LocalMessage)=>m.id));
    return {
      success: true,
      messages,
      hasMore: !!json?.data?.hasMore,
    };
  } catch {
    return { success: false, messages: [], hasMore: false, error: "Connexion impossible." };
  }
}

export async function sendChatMessage(
  conversationId: string,
  body: string,
  attachment?: ChatAttachmentItem | null
): Promise<{ success: boolean; message?: ChatMessageItem; error?: string }> {
  try {
    const response = await fetch(
      `/api/messages/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, attachment: attachment || undefined }),
      }
    );
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return { success: false, error: errorOf(json, "Envoi impossible.") };
    }
    return { success: true, message: json.data.message };
  } catch {
    return { success: false, error: "Connexion impossible : le message n'a pas été envoyé." };
  }
}

/** Établit un devis (formateur / vendeur du fil) sur un contenu qu'il possède. */
export async function createChatQuoteApi(
  conversationId: string,
  payload: {
    targetType: "course" | "product";
    targetId: string;
    discountPercent?: number;
    finalPriceUsd?: number;
  }
): Promise<{ success: boolean; quote?: ChatQuoteItem; error?: string }> {
  try {
    const response = await fetch(
      `/api/messages/conversations/${encodeURIComponent(conversationId)}/quote`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return { success: false, error: errorOf(json, "Devis impossible à établir.") };
    }
    return { success: true, quote: json?.data?.quote };
  } catch {
    return { success: false, error: "Connexion impossible." };
  }
}

/** Signale la conversation (avec captures d'écran) pour la modération. */
export async function reportConversationApi(
  conversationId: string,
  payload: { reason: string; details: string; attachments?: string[] }
): Promise<{ success: boolean; reference?: string; error?: string }> {
  try {
    const response = await fetch(
      `/api/messages/conversations/${encodeURIComponent(conversationId)}/report`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return { success: false, error: errorOf(json, "Signalement impossible.") };
    }
    return { success: true, reference: String(json.reference || "") };
  } catch {
    return { success: false, error: "Connexion impossible." };
  }
}

export async function markConversationReadApi(conversationId: string): Promise<void> {
  await fetch(`/api/messages/conversations/${encodeURIComponent(conversationId)}/read`, {
    method: "POST",
  }).catch(() => null);
}

export async function archiveConversationApi(
  conversationId: string,
  archived: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    const response = await fetch(
      `/api/messages/conversations/${encodeURIComponent(conversationId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived }),
      }
    );
    const json = await readJson(response);
    if (!response.ok || !json?.success) return { success: false, error: errorOf(json, "Action impossible.") };
    return { success: true };
  } catch {
    return { success: false, error: "Connexion impossible." };
  }
}

export async function fetchUnreadSummary(): Promise<{
  total: number;
  asLearner: number;
  asInstructor: number;
  asVendor: number;
  asProfessional: number;
  byConversation: Array<{ conversationId: string; unread: number }>;
}> {
  const empty = {
    total: 0,
    asLearner: 0,
    asInstructor: 0,
    asVendor: 0,
    asProfessional: 0,
    byConversation: [] as Array<{ conversationId: string; unread: number }>,
  };
  try {
    const response = await fetch("/api/messages/unread", { cache: "no-store" });
    const json = await readJson(response);
    if (!response.ok || !json?.success) return empty;
    const data = json?.data || {};
    return {
      total: Number(data.total || 0),
      asLearner: Number(data.asLearner || 0),
      asInstructor: Number(data.asInstructor || 0),
      asVendor: Number(data.asVendor || 0),
      asProfessional: Number(data.asProfessional || 0),
      byConversation: Array.isArray(data.byConversation) ? data.byConversation : [],
    };
  } catch {
    return empty;
  }
}

export async function reportChatMessage(
  messageId: string,
  reason: string,
  details = ""
): Promise<{ success: boolean; error?: string }> {
  try {
    const response = await fetch("/api/messages/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId, reason, details }),
    });
    const json = await readJson(response);
    if (!response.ok || !json?.success) return { success: false, error: errorOf(json, "Signalement impossible.") };
    return { success: true };
  } catch {
    return { success: false, error: "Connexion impossible." };
  }
}

