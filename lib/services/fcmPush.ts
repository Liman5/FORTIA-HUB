// ============================================================
// FORTIA HUB — Envoi de notifications FIREBASE CLOUD MESSAGING (FCM)
// ------------------------------------------------------------
// Côté serveur uniquement. Utilise le compte de service Firebase
// (FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY)
// pour obtenir un jeton OAuth2 (JWT RS256) puis appeler l'API FCM HTTP v1.
// Best-effort : si la configuration manque, on ne fait rien (le Web Push
// VAPID et la notification en base restent actifs).
// ============================================================
import { createSign } from "node:crypto";
import { prisma } from "@/lib/prisma";

interface ServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

function serviceAccount(): ServiceAccount | null {
  const projectId = process.env.FIREBASE_PROJECT_ID || "fortia-hub";
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL || "";
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n");
  if (!clientEmail || !privateKey) return null;
  return { projectId, clientEmail, privateKey };
}

/** Le serveur peut-il envoyer des notifications FCM ? */
export function isFcmConfigured(): boolean {
  return !!serviceAccount();
}

let cachedAccessToken: { value: string; expiresAt: number } | null = null;

function base64url(value: string | Buffer): string {
  return Buffer.from(value)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function getAccessToken(sa: ServiceAccount): Promise<string | null> {
  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) {
    return cachedAccessToken.value;
  }
  try {
    const now = Math.floor(Date.now() / 1000);
    const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claim = base64url(
      JSON.stringify({
        iss: sa.clientEmail,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      })
    );
    const signer = createSign("RSA-SHA256");
    signer.update(`${header}.${claim}`);
    signer.end();
    const signature = base64url(signer.sign(sa.privateKey));
    const assertion = `${header}.${claim}.${signature}`;

    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
            signal: AbortSignal.timeout(5000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
    });
    const json: { access_token?: string; expires_in?: number; error?: string } | null = await response
      .json()
      .catch(() => null);
    if (!response.ok || !json?.access_token) {
      console.warn("[FCM] Jeton OAuth2 refusé:", json?.error || response.status);
      return null;
    }
    cachedAccessToken = {
      value: json.access_token,
      expiresAt: Date.now() + (Number(json.expires_in) || 3600) * 1000,
    };
    return json.access_token;
  } catch (error) {
    console.warn("[FCM] Obtention du jeton OAuth2 impossible:", (error as Error)?.message);
    return null;
  }
}

export interface FcmPayload {
  title: string;
  body?: string;
  /** Chemin interne (ex. /messages?c=…) ou URL absolue. */
  url?: string;
  tag?: string;
}

function absoluteUrl(path: string | undefined): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || "https://fortiahub.com")
    .split(",")[0]
    .replace(/\/$/, "");
  const value = String(path || "/");
  return /^https?:\/\//i.test(value) ? value : `${base}${value.startsWith("/") ? "" : "/"}${value}`;
}

/**
 * Envoie une notification aux appareils FCM d'un utilisateur.
 * Les jetons devenus invalides (UNREGISTERED / 404) sont supprimés.
 */
export async function sendFcmToUser(
  userId: string,
  payload: FcmPayload
): Promise<{ sent: number; failed: number }> {
  const sa = serviceAccount();
  if (!sa) return { sent: 0, failed: 0 };

  let tokens: Array<{ id: string; token: string }> = [];
  try {
    tokens = await prisma.fcmToken.findMany({
      where: { userId },
      select: { id: true, token: true },
    });
  } catch (error) {
    console.warn("[FCM] Lecture des jetons impossible:", (error as Error)?.message);
    return { sent: 0, failed: 0 };
  }
  if (tokens.length === 0) return { sent: 0, failed: 0 };

  const accessToken = await getAccessToken(sa);
  if (!accessToken) return { sent: 0, failed: 0 };

  const link = absoluteUrl(payload.url);
  let sent = 0;
  let failed = 0;

  await Promise.all(
    tokens.map(async (row) => {
      try {
        const response = await fetch(
          `https://fcm.googleapis.com/v1/projects/${sa.projectId}/messages:send`,
          {
            method: "POST",
            signal: AbortSignal.timeout(5000),
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              message: {
                token: row.token,
                notification: {
                  title: payload.title,
                  body: payload.body || "",
                },
                data: {
                  url: link,
                  tag: payload.tag || "",
                },
                android: {
                  priority: "HIGH",
                  notification: { icon: "ic_fortia_notification", color: "#D69E25", channel_id: "fortia_updates", visibility: "PRIVATE", tag: payload.tag || undefined },
                },
                webpush: {
                  // Urgency HIGH : demande à Chrome/Android d'afficher la
                  // notification en surimpression (heads-up) à l'écran.
                  headers: { Urgency: "high", TTL: "86400" },
                  fcm_options: { link },
                  notification: {
                    icon: "/pwa-192x192.png",
                    badge: "/pwa-96x96.png",
                  },
                },
              },
            }),
          }
        );

        if (response.ok) {
          sent++;
          await prisma.fcmToken
            .update({ where: { id: row.id }, data: { lastUsedAt: new Date() } })
            .catch(() => null);
          return;
        }

        failed++;
        const detail = await response.text().catch(() => "");
        // Jeton obsolète / désinstallé → suppression (comme le Web Push).
        if (response.status === 404 || /UNREGISTERED/i.test(detail)) {
          await prisma.fcmToken.delete({ where: { id: row.id } }).catch(() => null);
          console.warn("[FCM] Jeton invalide supprimé:", "enregistrement expire");
        }
      } catch (error) {
        failed++;
        console.warn("[FCM] Envoi échoué:", (error as Error)?.message);
      }
    })
  );

  return { sent, failed };
}


/** Native Android software-update event; this sender deliberately has no web payload. */
export async function createMobileUpdateSender(versionCode: number) {
  if (!Number.isSafeInteger(versionCode) || versionCode < 1 || versionCode > 2100000000) return null;
  const sa = serviceAccount();
  if (!sa || sa.projectId !== "fortia-hub") return null;
  const accessToken = await getAccessToken(sa);
  if (!accessToken) return null;
  const tag = "fortia-mobile-update-" + versionCode;
  const link = "https://www.fortiahub.com/?mobile-update=1";
  return async (row: { id: string; token: string }): Promise<boolean> => {
    try {
      const response = await fetch(
        "https://fcm.googleapis.com/v1/projects/" + sa.projectId + "/messages:send",
        {
          method: "POST",
          signal: AbortSignal.timeout(5000),
          headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
          body: JSON.stringify({ message: {
            token: row.token,
            notification: { title: "Nouvelle mise à jour disponible", body: "Ouvrez Fortia Hub pour installer la dernière version." },
            data: { url: link, tag, kind: "mobile-update", versionCode: String(versionCode) },
            android: {
              priority: "HIGH",
              ttl: "86400s",
              notification: { icon: "ic_fortia_notification", color: "#D69E25", channel_id: "fortia_updates", visibility: "PRIVATE", tag },
            },
          } }),
        }
      );
      if (response.ok) {
        await prisma.fcmToken.updateMany({ where: { id: row.id, token: row.token }, data: { lastUsedAt: new Date() } }).catch(() => null);
        return true;
      }
      const detail = await response.text().catch(() => "");
      if (response.status === 404 || /UNREGISTERED/i.test(detail)) {
        await prisma.fcmToken.deleteMany({ where: { id: row.id, token: row.token } }).catch(() => null);
      }
      return false;
    } catch {
      return false;
    }
  };
}
