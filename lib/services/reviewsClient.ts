"use client";

// ============================================================
// FORTIA HUB — CLIENT FRONTEND DES AVIS VÉRIFIÉS
// ------------------------------------------------------------
// Les contrôles (achat réel, propriétaire, unicité) sont faits côté
// serveur ; ce client ne fait que transporter les requêtes.
// ============================================================

export interface ReviewStatsPayload {
  average: number;
  total: number;
  distribution: Record<"1" | "2" | "3" | "4" | "5", number>;
  percentages: { positive: number; mixed: number; negative: number };
}

export interface ReviewItem {
  id: string;
  rating: number;
  comment: string;
  reply: string;
  repliedAt: string | null;
  createdAt: string;
  updatedAt: string;
  verified: boolean;
  mine: boolean;
  user: { name: string; avatar: string };
  targetId?: string;
  targetTitle?: string;
}

export interface EligibilityPayload {
  canReview: boolean;
  reason: string;
  isOwner: boolean;
  purchased: boolean;
  myReview: ReviewItem | null;
  targetTitle: string;
}

async function readJson(response: Response): Promise<Record<string, any> | null> {
  return response.json().catch(() => null);
}

function errorOf(json: Record<string, any> | null, fallback: string): string {
  return String(json?.error || json?.message || fallback);
}

/** En-tête administrateur (token admin du navigateur) pour les routes /api/admin/*. */
function adminHeaders(withJson = true): Record<string, string> {
  const headers: Record<string, string> = withJson ? { "Content-Type": "application/json" } : {};
  try {
    const token = localStorage.getItem("fortia_admin_token");
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch {
    // Stockage indisponible : la session utilisateur admin reste transmise par cookie.
  }
  return headers;
}

export async function fetchReviews(params: {
  type: "course" | "product";
  targetId: string;
  filter?: "all" | "positive" | "mixed" | "negative";
  stars?: number | null;
  sort?: "recent" | "highest" | "lowest";
  limit?: number;
  offset?: number;
}): Promise<{
  success: boolean;
  stats?: ReviewStatsPayload;
  reviews: ReviewItem[];
  total: number;
  hasMore: boolean;
  error?: string;
}> {
  try {
    const query = new URLSearchParams({
      type: params.type,
      targetId: params.targetId,
      filter: params.filter || "all",
      sort: params.sort || "recent",
      limit: String(params.limit || 10),
      offset: String(params.offset || 0),
    });
    if (params.stars) query.set("stars", String(params.stars));
    const response = await fetch(`/api/reviews?${query.toString()}`, { cache: "no-store" });
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return { success: false, reviews: [], total: 0, hasMore: false, error: errorOf(json, "Avis indisponibles.") };
    }
    return {
      success: true,
      stats: json.data.stats,
      reviews: json.data.reviews || [],
      total: Number(json.data.total || 0),
      hasMore: !!json.data.hasMore,
    };
  } catch {
    return { success: false, reviews: [], total: 0, hasMore: false, error: "Connexion impossible." };
  }
}

export async function fetchReviewEligibility(
  type: "course" | "product",
  targetId: string
): Promise<EligibilityPayload | null> {
  try {
    const response = await fetch(
      `/api/reviews/eligibility?type=${type}&targetId=${encodeURIComponent(targetId)}`,
      { cache: "no-store" }
    );
    const json = await readJson(response);
    if (!response.ok || !json?.success) return null;
    return json.data as EligibilityPayload;
  } catch {
    return null;
  }
}

export async function submitReview(input: {
  type: "course" | "product";
  targetId: string;
  rating: number;
  comment: string;
}): Promise<{ success: boolean; error?: string; stats?: ReviewStatsPayload }> {
  try {
    const response = await fetch("/api/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return { success: false, error: errorOf(json, "Publication impossible.") };
    }
    return { success: true, stats: json?.data?.stats };
  } catch {
    return { success: false, error: "Connexion impossible." };
  }
}

export async function deleteMyReview(
  reviewId: string,
  type: "course" | "product"
): Promise<{ success: boolean; error?: string }> {
  try {
    const response = await fetch(
      `/api/reviews/${encodeURIComponent(reviewId)}?type=${type}`,
      { method: "DELETE" }
    );
    const json = await readJson(response);
    if (!response.ok || !json?.success) return { success: false, error: errorOf(json, "Suppression impossible.") };
    return { success: true };
  } catch {
    return { success: false, error: "Connexion impossible." };
  }
}

export async function replyToReviewApi(
  reviewId: string,
  type: "course" | "product",
  reply: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const response = await fetch(`/api/reviews/${encodeURIComponent(reviewId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, reply }),
    });
    const json = await readJson(response);
    if (!response.ok || !json?.success) return { success: false, error: errorOf(json, "Réponse impossible.") };
    return { success: true };
  } catch {
    return { success: false, error: "Connexion impossible." };
  }
}

export async function reportReviewApi(
  reviewId: string,
  type: "course" | "product",
  reason: string,
  details = ""
): Promise<{ success: boolean; error?: string }> {
  try {
    const response = await fetch(`/api/reviews/${encodeURIComponent(reviewId)}/report`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, reason, details }),
    });
    const json = await readJson(response);
    if (!response.ok || !json?.success) return { success: false, error: errorOf(json, "Signalement impossible.") };
    return { success: true };
  } catch {
    return { success: false, error: "Connexion impossible." };
  }
}

export async function fetchManageableReviews(
  type: "course" | "product",
  targetId?: string
): Promise<{ success: boolean; reviews: ReviewItem[]; total: number; hiddenCount: number; error?: string }> {
  try {
    const query = new URLSearchParams({ type });
    if (targetId) query.set("targetId", targetId);
    const response = await fetch(`/api/reviews/manage?${query.toString()}`, { cache: "no-store" });
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return { success: false, reviews: [], total: 0, hiddenCount: 0, error: errorOf(json, "Avis indisponibles.") };
    }
    return {
      success: true,
      reviews: json.data.reviews || [],
      total: Number(json.data.total || 0),
      hiddenCount: Number(json.data.hiddenCount || 0),
    };
  } catch {
    return { success: false, reviews: [], total: 0, hiddenCount: 0, error: "Connexion impossible." };
  }
}

export interface ModerationReport {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  details: string;
  excerpt: string;
  /** Captures d'écran jointes au signalement (URL publiques). */
  attachments?: string[];
  status: string;
  createdAt: string;
  reporterName: string;
  resolvedAt: string | null;
  resolutionNote: string;
  targetTitle: string;
  rating: number | null;
  reviewHidden: boolean | null;
  authorName: string | null;
  reviewText: string;
}

export async function fetchModerationReports(
  status: "open" | "all" = "open"
): Promise<{ success: boolean; reports: ModerationReport[]; error?: string }> {
  try {
    const response = await fetch(`/api/admin/reviews?status=${status}`, {
      cache: "no-store",
      headers: adminHeaders(false),
    });
    const json = await readJson(response);
    if (!response.ok || !json?.success) {
      return { success: false, reports: [], error: errorOf(json, "Signalements indisponibles.") };
    }
    return { success: true, reports: json.data.reports || [] };
  } catch {
    return { success: false, reports: [], error: "Connexion impossible." };
  }
}

export async function reviewModerationAction(body: Record<string, unknown>): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const response = await fetch("/api/admin/reviews", {
      method: "PATCH",
      headers: adminHeaders(true),
      body: JSON.stringify(body),
    });
    const json = await readJson(response);
    if (!response.ok || !json?.success) return { success: false, error: errorOf(json, "Action impossible.") };
    return { success: true };
  } catch {
    return { success: false, error: "Connexion impossible." };
  }
}

