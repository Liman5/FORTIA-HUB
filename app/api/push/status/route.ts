import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { prisma } from "@/lib/prisma";
import { isFcmConfigured } from "@/lib/services/fcmPush";

export const dynamic = "force-dynamic";

/**
 * GET /api/push/status — état des notifications push pour l'utilisateur connecté.
 * Sert au diagnostic dans l'espace membre : combien d'appareils sont abonnés.
 */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser(request).catch(() => null);
  if (!user) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  const [fcm, webpush] = await Promise.all([
    prisma.fcmToken.count({ where: { userId: user.id } }),
    prisma.pushSubscription.count({ where: { userId: user.id } }),
  ]);

  return NextResponse.json({
    success: true,
    fcmConfigured: isFcmConfigured(),
    vapidConfigured: !!process.env.VAPID_PUBLIC_KEY,
    devices: { fcm, webpush, total: fcm + webpush },
  });
}
