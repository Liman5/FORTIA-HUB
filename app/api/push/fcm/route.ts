import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { prisma } from "@/lib/prisma";
import { isFcmConfigured } from "@/lib/services/fcmPush";
import { storedFcmUserAgent } from "@/lib/server/mobileUpdate";

export const dynamic = "force-dynamic";

/**
 * GET /api/push/fcm — le serveur peut-il envoyer des notifications FCM ?
 * (indique au client s'il doit enregistrer un jeton Firebase)
 */
export async function GET() {
  return NextResponse.json({
    configured: isFcmConfigured(),
    projectId: process.env.FIREBASE_PROJECT_ID || "fortia-hub",
  });
}

/**
 * POST /api/push/fcm { token, platform? }
 * Enregistre le jeton FCM de l'appareil pour l'utilisateur connecté.
 * L'identité vient UNIQUEMENT du cookie JWT — jamais d'un userId client.
 */
export async function POST(request: NextRequest) {
  const currentUser = await getCurrentUser(request).catch(() => null);
  if (!currentUser) {
    return NextResponse.json({ error: "Non authentifié. Veuillez vous connecter." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const token = String(body?.token || "").trim();
  if (!token || token.length < 40 || token.length > 4096) {
    return NextResponse.json({ error: "Jeton FCM invalide." }, { status: 400 });
  }

  try {
    const saved = await prisma.fcmToken.upsert({
      where: { token },
      create: {
        userId: currentUser.id,
        token,
        platform: String(body?.platform || "web").slice(0, 20),
        userAgent: storedFcmUserAgent(request.headers.get("user-agent") || "", String(body?.platform || "web").slice(0, 20), body?.versionCode),
      },
      update: {
        userId: currentUser.id,
        platform: String(body?.platform || "web").slice(0, 20),
        userAgent: storedFcmUserAgent(request.headers.get("user-agent") || "", String(body?.platform || "web").slice(0, 20), body?.versionCode),
      },
      select: { id: true },
    });
    return NextResponse.json({ success: true, id: saved.id }, { status: 201 });
  } catch (error) {
    console.warn("[FCM] Enregistrement du jeton impossible:", (error as Error)?.message);
    return NextResponse.json({ error: "Impossible d'enregistrer le jeton FCM." }, { status: 500 });
  }
}

/**
 * DELETE /api/push/fcm?token=...
 * Désinscrit l'appareil de l'utilisateur connecté (déconnexion / notifications coupées).
 */
export async function DELETE(request: NextRequest) {
  const currentUser = await getCurrentUser(request).catch(() => null);
  if (!currentUser) {
    return NextResponse.json({ error: "Non authentifié. Veuillez vous connecter." }, { status: 401 });
  }
  const token = new URL(request.url).searchParams.get("token") || "";
  if (!token) {
    return NextResponse.json({ error: "Paramètre token manquant." }, { status: 400 });
  }
  try {
    const result = await prisma.fcmToken.deleteMany({
      where: { token, userId: currentUser.id },
    });
    return NextResponse.json({ success: true, deleted: result.count });
  } catch (error) {
    console.warn("[FCM] Suppression du jeton impossible:", (error as Error)?.message);
    return NextResponse.json({ error: "Impossible de supprimer le jeton FCM." }, { status: 500 });
  }
}
