import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { rateLimitPersistent } from "@/lib/server/rateLimit";
import { getCurrentUser } from "@/lib/services/authSession";
import { deliverUserPush } from "@/lib/services/notifyUser";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const user = await getCurrentUser(request).catch(() => null);
  if (!user) return NextResponse.json({ error: "Connexion requise." }, { status: 401 });
  const retry = await rateLimitPersistent("push-test:" + user.id, 3, 60_000);
  if (retry) return NextResponse.json({ error: "Attendez un instant avant un nouveau test." }, {
    status: 429, headers: { "Retry-After": String(retry) },
  });

  const [fcm, webpush] = await Promise.all([
    prisma.fcmToken.count({ where: { userId: user.id } }),
    prisma.pushSubscription.count({ where: { userId: user.id } }),
  ]);
  const delivery = await deliverUserPush(user.id, {
    title: "Test de notification Fortia Hub",
    message: "Cet appareil vient de recevoir une notification de test.",
    linkTab: "notifications",
  }, crypto.randomUUID());
  return NextResponse.json({
    success: true,
    devices: { fcm, webpush, total: fcm + webpush },
    delivery,
    accepted: delivery.webpush.sent + delivery.fcm.sent,
  });
}
