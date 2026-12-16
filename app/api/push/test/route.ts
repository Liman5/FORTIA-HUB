import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { prisma } from "@/lib/prisma";
import { notifyUser } from "@/lib/services/notifyUser";

export const dynamic = "force-dynamic";

/**
 * POST /api/push/test
 * Envoie une notification de test à l'utilisateur connecté (base + Web Push +
 * FCM) sur ses propres appareils, et retourne le nombre d'appareils abonnés.
 */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser(request).catch(() => null);
  if (!user) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  const [fcm, webpush] = await Promise.all([
    prisma.fcmToken.count({ where: { userId: user.id } }),
    prisma.pushSubscription.count({ where: { userId: user.id } }),
  ]);

  const notificationId = await notifyUser(user.id, {
    title: "Test de notification FORTIA HUB",
    message: "Si vous voyez ce message, les notifications fonctionnent 🎉",
    type: "info",
    linkTab: "member",
  });

  return NextResponse.json({
    success: true,
    notificationId,
    devices: { fcm, webpush, total: fcm + webpush },
    fcmConfigured: !!process.env.FIREBASE_CLIENT_EMAIL && !!process.env.FIREBASE_PRIVATE_KEY,
    vapidConfigured: !!process.env.VAPID_PUBLIC_KEY,
  });
}
