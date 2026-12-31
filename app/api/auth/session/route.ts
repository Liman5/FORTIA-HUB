import { prisma } from "@/lib/prisma";
import {effectiveEntitlement} from "@/lib/modules/payments/entitlements";
import {ownership} from "@/lib/data/ownedItems";
import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookie,
  extendSessionIfNeeded,
  getCurrentUser,
  revokeSession,
  setSessionCookie,
} from "@/lib/services/authSession";
import { isTwoFactorEnabled } from "@/lib/services/twoFactor";
import { notifyUser } from "@/lib/services/notifyUser";

export const dynamic = "force-dynamic";

/**
 * GET /api/auth/session
 * Vérifie la session JWT (cookie HttpOnly) et retourne l'utilisateur connecté.
 * Prolonge aussi la session si elle approche de son terme (30 jours glissants).
 * Retourne 401 si non authentifié.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getCurrentUser(request);
    if (!user) {
      return NextResponse.json(
        { error: "Non authentifié. Veuillez vous connecter." },
        { status: 401 }
      );
    }

    const [twoFactorEnabled,rights,enrollments,certificates]=await Promise.all([
 isTwoFactorEnabled(user.id),
 prisma.entitlement.findMany({where:{userId:user.id,resourceType:{in:["course","product"]}}}),
 prisma.courseEnrollment.findMany({where:{userId:user.id},select:{courseId:true,progress:true}}),
 prisma.certificate.findMany({where:{userId:user.id},select:{certificateNumber:true,courseId:true,studentName:true,courseTitle:true,category:true,issueDate:true,grade:true,qrCodeUrl:true,verified:true}})
 ]);
 const access=ownership([...user.enrolledCourseIds,...enrollments.map(e=>e.courseId)],user.purchasedProductIds,await Promise.all(rights.map(async r=>({...r,status:await effectiveEntitlement(r)?"active":"revoked"}))));
 const courseProgress={...user.courseProgress,...Object.fromEntries(enrollments.map(e=>[e.courseId,e.progress]))};
 const earnedCertificates=[...certificates.map(c=>({...c,id:c.certificateNumber})),...user.earnedCertificates.filter(c=>!certificates.some(row=>row.certificateNumber===c.id))];
 const response = NextResponse.json({success:true,user:{...user,...access,courseProgress,earnedCertificates,twoFactorEnabled}},{headers:{"Cache-Control":"private, no-store"}});

    // Renouvellement glissant : l'app reste connectée tant qu'elle est utilisée.
    const extended = await extendSessionIfNeeded(request);
    if (extended) setSessionCookie(response, extended.token, extended.expiresAt);

    return response;
  } catch (error: any) {
    console.error("[AUTH SESSION] Erreur de vérification:", error?.message);
    return NextResponse.json(
      { error: "Erreur serveur lors de la vérification de la session." },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/auth/session
 * Déconnecte l'utilisateur : révoque la session en base et efface le cookie.
 */
export async function DELETE(request: NextRequest) {
  try {
    // Notification de sécurité AVANT de révoquer (on a encore l'identité).
    const currentUser = await getCurrentUser(request).catch(() => null);
    // Only remove this device's token, under the authenticated session identity.
    const body = await request.json().catch(() => null);
    const token = typeof body?.nativePushToken === "string" ? body.nativePushToken.trim() : "";
    if (currentUser?.id && token.length >= 40 && token.length <= 4096) {
      await prisma.fcmToken.deleteMany({ where: { token, userId: currentUser.id, platform: "android" } }).catch(() => null);
    }
    await revokeSession(request);
    if (currentUser?.id) {
      await notifyUser(currentUser.id, {
        title: "Déconnexion de votre compte",
        message:
          "Une déconnexion a été effectuée sur votre compte FORTIA HUB. Si ce n'était pas vous, changez votre mot de passe et activez la 2FA.",
        type: "warning",
        linkTab: "member",
      }).catch(() => null);
    }
    const response = NextResponse.json({ success: true, message: "Déconnexion réussie." });
    clearSessionCookie(response);
    return response;
  } catch (error: any) {
    console.error("[AUTH SESSION] Erreur de déconnexion:", error?.message);
    return NextResponse.json(
      { error: "Erreur serveur lors de la déconnexion." },
      { status: 500 }
    );
  }
}
