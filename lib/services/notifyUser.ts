// ============================================================
// FORTIA HUB — Notifications utilisateur (en base + Web Push)
// ------------------------------------------------------------
// Helper unique : crée la notification en base puis envoie le
// Web Push à tous les appareils de l'utilisateur (best-effort).
// ============================================================
import {createHash} from "node:crypto";
import {notificationDeepLink,privateNotificationLink} from "@/lib/data/notificationTarget";
import { prisma } from "@/lib/prisma";
import { sendPushToUser } from "./webPush";
import { sendFcmToUser } from "./fcmPush";

/** Mappe un onglet interne (linkTab) vers une URL de l'application. */
export function notifTargetUrl(linkTab?: string): string {
  const deepLink=notificationDeepLink(linkTab);
  if(deepLink)return deepLink;
  switch (linkTab) {
    case "academy":
      return "/academy";
    case "vendor":
      return "/vendor";
    case "marketplace":
      return "/marketplace";
    case "services":
      return "/services";
    case "instructor":
      return "/instructor";
    case "member":
      return "/member";
    case "notifications":
      return "/notifications";
    default:
      // Lien profond vers une conversation pédagogique : "messages:<id>".
      if (privateNotificationLink(linkTab)) {
        return "/notifications";
      }
      return "/";
  }
}

export interface NotifyUserData {
  title: string;
  message: string;
  type?: "info" | "success" | "warning" | "error";
  linkTab?: string;
}

/**
 * Crée la notification pour l'utilisateur ET envoie le Web Push.
 * Ne lève jamais : toute erreur est loggée et le flux continue.
 */
export async function deliverUserPush(userId: string, data: NotifyUserData, tag?: string) {
  const payload = {
    title: data.title,
    // Private conversation text stays in the signed-in notification centre.
    body: privateNotificationLink(data.linkTab)
      ? "Ouvrez Fortia Hub pour consulter cette notification."
      : data.message,
    url: notifTargetUrl(data.linkTab),
    tag,
  };
  const [webpush, fcm] = await Promise.allSettled([
    sendPushToUser(userId, payload),
    sendFcmToUser(userId, payload),
  ]);
  const counts = (r: typeof webpush) => r.status === "fulfilled" ? r.value : { sent: 0, failed: 1 };
  return { webpush: counts(webpush), fcm: counts(fcm) };
}

export async function notifyUser(userId: string, data: NotifyUserData): Promise<string | null> {
  let notifId: string | null = null;
  try {
    const notification = await prisma.notification.create({
      data: {
        userId,
        title: data.title,
        message: data.message,
        type: data.type === "error" ? "warning" : data.type || "info",
        linkTab: data.linkTab || "",
        isGlobal: false,
        isRead: false,
      },
      select: { id: true },
    });
    notifId = notification.id;
  } catch (error) {
    console.warn("[NOTIFY] Notification en base indisponible:", (error as Error)?.message);
  }

  await deliverUserPush(userId, data, notifId || crypto.randomUUID());
  return notifId;
}

/**
 * Notification GLOBALE (diffusée à tous) : annonces, blogs, publicités…
 * Crée une ligne `isGlobal: true` vue par tous les utilisateurs.
 * Ne lève jamais : toute erreur est loggée et le flux continue.
 */
export async function broadcastNotification(data: NotifyUserData): Promise<string | null> {
  try {
    const n = await prisma.notification.create({
      data: {
        title: data.title,
        message: data.message,
        type: (data.type || "info") as any,
        linkTab: data.linkTab || "",
        isGlobal: true,
        isRead: false,
      } as any,
    });
    return n.id;
  } catch (e: any) {
    console.warn("[NOTIFY] Création de la notification globale impossible:", e?.message);
    return null;
  }
}

// Stable event identity, independent of the e-mail provider; only active owner receives it.
export async function notifyUserOnce(userId:string,eventId:string,data:NotifyUserData):Promise<void>{
 try{
  const user=await prisma.user.findUnique({where:{id:userId},select:{isActive:true,isDemo:true,accountStatus:true}});
  if(!user?.isActive||user.isDemo||user.accountStatus!=="active")return;
  const id="event-"+createHash("sha256").update(userId+"|"+eventId).digest("hex");
  const claim=await prisma.notification.createMany({data:[{id,userId,title:data.title,message:data.message,type:data.type==="error"?"warning":data.type||"info",linkTab:data.linkTab||"",isGlobal:false,isRead:false}],skipDuplicates:true});
  if(claim.count===1)await deliverUserPush(userId,data,id);
 }catch{console.warn("[NOTIFY] Notification événementielle indisponible.");}
}
