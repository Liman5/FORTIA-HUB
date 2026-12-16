"use client";

// ============================================================
// FORTIA HUB — Firebase Cloud Messaging (client / navigateur)
// ------------------------------------------------------------
// • Demande (ou réutilise) l'autorisation de notification.
// • Récupère un jeton FCM pour CE navigateur et l'enregistre côté serveur
//   (POST /api/push/fcm) — l'identité vient du cookie de session.
// • Le service worker existant (/sw.js) affiche les notifications reçues
//   lorsque l'application est fermée (payload FCM géré dans sw.js).
//
// La configuration Firebase ci-dessous est PUBLIQUE (elle est de toute façon
// visible dans le bundle). Surchargeable par variables NEXT_PUBLIC_FIREBASE_*.
// ============================================================

/** Valeurs officielles du projet FORTIA HUB (repli si l'env est absente/incorrecte). */
const DEFAULTS = {
  apiKey: "AIzaSyAr4u1tO8b20ioRXcGC9CSG1y6_3d1gFXo",
  authDomain: "fortia-hub.firebaseapp.com",
  projectId: "fortia-hub",
  storageBucket: "fortia-hub.firebasestorage.app",
  messagingSenderId: "291275202129",
  appId: "1:291275202129:web:a0aac8f870f8af5a5ba270",
  measurementId: "G-ME06MYQG21",
};

/**
 * Nettoie une valeur d'environnement : espaces + guillemets parasites
 * (copier-coller dans Vercel ajoute souvent "…" ou des espaces, ce qui rend
 * l'appId invalide et provoque « 400 INVALID_ARGUMENT » côté Firebase).
 */
function cleanEnv(value: string | undefined, fallback: string): string {
  const raw = String(value ?? "")
    .trim()
    .replace(/^["'`\s]+/, "")
    .replace(/["'`\s]+$/, "")
    .trim();
  return raw || fallback;
}

const FIREBASE_CONFIG = (() => {
  const apiKey = cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_API_KEY, DEFAULTS.apiKey);
  const authDomain = cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN, DEFAULTS.authDomain);
  const projectId = cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, DEFAULTS.projectId);
  const storageBucket = cleanEnv(
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    DEFAULTS.storageBucket
  );
  const senderId = cleanEnv(
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ||
      process.env.NEXT_PUBLIC_FIREBASE_SENDER_ID,
    DEFAULTS.messagingSenderId
  );
  const rawAppId = cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_APP_ID, DEFAULTS.appId);
  // Format attendu : 1:291275202129:web:a0aac8f870f8af5a5ba270
  const appId = /^\d+:\d+:(web|android|ios):[0-9a-fA-F]+$/.test(rawAppId)
    ? rawAppId
    : DEFAULTS.appId;

  return {
    apiKey: /^AIza[0-9A-Za-z_-]{20,}$/.test(apiKey) ? apiKey : DEFAULTS.apiKey,
    authDomain,
    projectId: /^[a-z0-9-]+$/.test(projectId) ? projectId : DEFAULTS.projectId,
    storageBucket,
    messagingSenderId: /^\d+$/.test(senderId) ? senderId : DEFAULTS.messagingSenderId,
    appId,
    measurementId: cleanEnv(
      process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
      DEFAULTS.measurementId
    ),
  };
})();

/** Clé publique VAPID du projet Firebase (Console → Cloud Messaging → Web Push). */
const FCM_VAPID_KEY = cleanEnv(process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY, "");

const TOKEN_STORAGE_KEY = "fortia_fcm_token";
const FCM_ERROR_KEY = "fortia_fcm_last_error";

/** Dernière erreur d'enregistrement FCM (affichée dans l'espace membre). */
export function getFcmLastError(): string {
  try {
    return localStorage.getItem(FCM_ERROR_KEY) || "";
  } catch {
    return "";
  }
}

/** Le navigateur peut-il recevoir des notifications FCM ? */
export function isFcmSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function getStoredFcmToken(): string {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function storeFcmToken(token: string) {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // stockage indisponible : le jeton reste en base
  }
}

/**
 * Enregistre le jeton FCM de ce navigateur pour l'utilisateur connecté.
 * Retourne true si le serveur a accepté le jeton.
 */
export async function registerFcmToken(): Promise<boolean> {
  if (!isFcmSupported()) return false;
  if (Notification.permission !== "granted") return false;

  try {
    // Le serveur sait-il envoyer des FCM ? (sinon inutile d'enregistrer)
    const status = await fetch("/api/push/fcm", { cache: "no-store" })
      .then((r) => r.json().catch(() => null))
      .catch(() => null);
    if (!status?.configured) return false;

    const [{ getApps, initializeApp }, { getMessaging, getToken, isSupported }] = await Promise.all([
      import("firebase/app"),
      import("firebase/messaging"),
    ]);
    if (!(await isSupported())) return false;

    const app = getApps().length > 0 ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
    const messaging = getMessaging(app);

    // Le service worker unique de l'application (/sw.js) reçoit les push.
    const registration = await navigator.serviceWorker.ready;

    // Un abonnement Web Push (clé VAPID serveur) peut déjà exister (repli
    // précédent). FCM exige un abonnement créé avec SA clé : on résilie l'ancien
    // (et on le retire côté serveur) pour éviter l'erreur ET une double
    // notification VAPID + FCM sur le même appareil.
    try {
      const existing = await registration.pushManager.getSubscription();
      if (existing) {
        const endpoint = existing.endpoint;
        await existing.unsubscribe().catch(() => {});
        await fetch(`/api/push?endpoint=${encodeURIComponent(endpoint)}`, {
          method: "DELETE",
        }).catch(() => null);
      }
    } catch {
      // ignore
    }

    const token = await getToken(messaging, {
      vapidKey: FCM_VAPID_KEY || undefined,
      serviceWorkerRegistration: registration,
    });
    if (!token) return false;

    const response = await fetch("/api/push/fcm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, platform: "web" }),
    });
    if (!response.ok) return false;

    storeFcmToken(token);
    try {
      localStorage.removeItem(FCM_ERROR_KEY);
    } catch {
      // ignore
    }
    return true;
  } catch (error) {
    // Clé VAPID manquante, navigateur sans push, réseau… → on garde la raison
    // pour l'afficher dans l'espace membre (diagnostic) et on nettoie.
    const message = (error as Error)?.message || "erreur inconnue";
    console.warn("[FCM] Enregistrement du jeton impossible:", message);
    try {
      localStorage.setItem(FCM_ERROR_KEY, message.slice(0, 200));
    } catch {
      // ignore
    }
    // La tentative FCM a pu créer un abonnement Push avec la clé VAPID
    // FIREBASE : le repli Web Push (autre clé) serait refusé en 403.
    // On retire cet abonnement pour repartir proprement.
    try {
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      if (existing) await existing.unsubscribe().catch(() => {});
    } catch {
      // ignore
    }
    return false;
  }
}

/** Désinscrit ce navigateur (désactivation des notifications). */
export async function unregisterFcmToken(): Promise<void> {
  const token = getStoredFcmToken();
  try {
    const { getApps } = await import("firebase/app");
    const { getMessaging, deleteToken } = await import("firebase/messaging");
    if (getApps().length > 0) {
      await deleteToken(getMessaging(getApps()[0])).catch(() => false);
    }
  } catch {
    // ignore
  }
  if (token) {
    await fetch(`/api/push/fcm?token=${encodeURIComponent(token)}`, { method: "DELETE" }).catch(
      () => null
    );
  }
  storeFcmToken("");
}
