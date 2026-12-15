"use client";

// ============================================================
// FORTIA HUB — CLIENT FRONTEND DE LA MESSAGERIE PÉDAGOGIQUE
// ------------------------------------------------------------
// Toutes les règles d'accès restent côté serveur : ce client ne fait
// que transporter les requêtes de l'interface.
// ============================================================

export interface ConversationListEntry {
  id: string;
  role: "learner" | "instructor";
  other: { id: string; name: string; avatar: string; role: "learner" | "instructor" };
  course: { id: string; title: string; slug: string; image: string };
  lastMessageAt: string | null;
  lastMessagePreview: string;
  unread: number;
  archived: boolean;
}

export interface ConversationDetail {
  id: string;
  role: "learner" | "instructor";
  other: { id: string; name: string; avatar: string; role: "learner" | "instructor" };
  course: { id: string; title: string; slug: string; image: string };
  lastReadAt: string | null;
}

export interface ChatMessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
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
  role?: "learner" | "instructor" | "all";
  archived?: boolean;
} = {}): Promise<{ success: boolean; conversations: ConversationListEntry[]; error?: string }> {
  try {
    const params = new URLSearchParams();
    if (options.role) params.set("role", options.role);
    if (options.archived) params.set("archived", "1");
    const response = await fetch(`/api/messages/conversations?${params.toString()}`, {
      cache: "no-store",
    });
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return { success: false, conversations: [], error: errorOf(json, "Conversations indisponibles.") };
    }
    return { success: true, conversations: json?.data?.conversations || [] };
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

export async function fetchConversationDetail(
  conversationId: string
): Promise<{ success: boolean; conversation?: ConversationDetail; error?: string }> {
  try {
    const response = await fetch(
      `/api/messages/conversations/${encodeURIComponent(conversationId)}`,
      { cache: "no-store" }
    );
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return { success: false, error: errorOf(json, "Conversation indisponible.") };
    }
    return { success: true, conversation: json.data.conversation };
  } catch {
    return { success: false, error: "Connexion impossible." };
  }
}

export async function fetchMessages(
  conversationId: string,
  options: { before?: string; limit?: number } = {}
): Promise<{ success: boolean; messages: ChatMessageItem[]; hasMore: boolean; error?: string }> {
  try {
    const params = new URLSearchParams();
    if (options.before) params.set("before", options.before);
    if (options.limit) params.set("limit", String(options.limit));
    const response = await fetch(
      `/api/messages/conversations/${encodeURIComponent(conversationId)}/messages?${params.toString()}`,
      { cache: "no-store" }
    );
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return { success: false, messages: [], hasMore: false, error: errorOf(json, "Messages indisponibles.") };
    }
    return {
      success: true,
      messages: json?.data?.messages || [],
      hasMore: !!json?.data?.hasMore,
    };
  } catch {
    return { success: false, messages: [], hasMore: false, error: "Connexion impossible." };
  }
}

export async function sendChatMessage(
  conversationId: string,
  body: string
): Promise<{ success: boolean; message?: ChatMessageItem; error?: string }> {
  try {
    const response = await fetch(
      `/api/messages/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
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
  byConversation: Array<{ conversationId: string; unread: number }>;
}> {
  try {
    const response = await fetch("/api/messages/unread", { cache: "no-store" });
    const json = await readJson(response);
    if (!response.ok || !json?.success) return { total: 0, byConversation: [] };
    return {
      total: Number(json?.data?.total || 0),
      byConversation: Array.isArray(json?.data?.byConversation) ? json.data.byConversation : [],
    };
  } catch {
    return { total: 0, byConversation: [] };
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

