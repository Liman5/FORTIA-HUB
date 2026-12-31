// ============================================================
// FORTIA HUB — API CLIENT ÉCRITURE
// Persiste les actions frontend dans Supabase via
// POST /api/platform/write (Prisma).
// ============================================================

import type { TrainingCenter } from "@/lib/types";

type WriteAction =
  | "submit-quote"
  | "submit-kyc"
  | "approve-kyc"
  | "submit-vendor-app"
  | "approve-vendor-app"
  | "reject-vendor-app"
  | "submit-order"
  | "save-commission-rule"
  | "delete-notification"
  | "submit-support"
  | "mark-notification-read"
  | "create-course"
  | "update-course"
  | "create-product"
  | "update-product"
  | "register-free-purchase"
  | "submit-payout"
  | "configure-wallet-destination"
  | "approve-payout"
  | "create-training-center"
  | "pay-training-center-fee"
  | "ban-training-center"
  | "delete-training-center"
  | "submit-course-by-instructor"
  | "suspend-course"
  | "delete-course"
  | "register-instructor-purchase"
  | "admin-add-instructor"
  | "update-training-center-config"
  | "rate-course"
  | "rate-product"
  | "create-service"
  | "update-service"
  | "delete-service"
  | "order-service"
  | "approve-kyc-full"
  | "update-freelance-profile"
  | "update-enterprise-profile"
  | "update-store"
  | "update-profile"
  | "sync-user-learning"
  | "issue-certificate"
  | "register-course-media-storage"
  | "create-course-category"
  | "update-course-category"
  | "delete-course-category"
  | "set-course-featured"
  // Bannières du site (module indépendant)
  | "create-banner"
  | "update-banner"
  | "delete-banner"
  // Blog (module éditorial)
  | "create-blog-post"
  | "update-blog-post"
  | "delete-blog-post"
  | "save-currency-config"
  | "save-seasonal-campaign"
  // Modération des contenus (formations & produits)
  | "moderate-content"
  | "restore-content"
  | "appeal-moderation";

export interface WriteResult {
  success: boolean;
  id?: string;
  error?: string;
  center?: TrainingCenter;
  status?: string;
  // Notations de formation (action "rate-course")
  rating?: number;
  reviewsCount?: number;
  alreadyRated?: boolean;
  message?: string;
  // Attestation officielle délivrée (action "issue-certificate")
  certificate?: {
    id: string;
    studentName: string;
    courseTitle: string;
    category: string;
    issueDate: string;
    grade: string;
    qrCodeUrl: string;
    verified: boolean;
    courseId?: string;
    userId?: string;
  };
}

/**
 * Envoie une action d'écriture à Supabase (via /api/platform/write).
 * Retourne { success: false } silencieusement si le réseau/base échoue
 * (le store conserve alors son fallback local — aucune rupture).
 */
export async function apiWritePlatform(
  action: WriteAction,
  data: Record<string, unknown>,
  asAdmin=false
): Promise<WriteResult> {
  try {
    const token=asAdmin&&typeof window!=="undefined"?localStorage.getItem("fortia_admin_token")||"":"";
    const res = await fetch("/api/platform/write", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token?{Authorization:"Bearer "+token}:{}) },
      body: JSON.stringify({ action, data }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      return { success: false, error: json.error || "Échec de l'écriture" };
    }
    return {
      success: true,
      id: json.id || json.storeId,
      rating: json.rating,
      reviewsCount: json.reviewsCount,
      alreadyRated: json.alreadyRated,
      message: json.message,
      center:json.center,
      status:json.status,
    };
  } catch (error: any) {
    console.warn("[Platform Write] Offline/erreur réseau:", error?.message);
    return { success: false };
  }
}