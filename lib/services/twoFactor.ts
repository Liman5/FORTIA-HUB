// ============================================================
// FORTIA HUB — Double authentification (2FA)
// ------------------------------------------------------------
// Le flag 2FA est stocké dans la table `platform_config`
// (clé = `2fa:user:{userId}`) afin de ne nécessiter AUCUNE
// migration de schéma. Le code de vérification est envoyé par
// e-mail (OTP 6 chiffres) et validé avant d'autoriser l'accès
// au compte ou d'activer/désactiver la 2FA.
// ============================================================
import { SignJWT, jwtVerify } from "jose";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { generateTotpSecret, buildOtpauthUrl, verifyTotp } from "./totp";

const TWO_FACTOR_KEY_PREFIX = "2fa:user:";

function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "JWT_SECRET est manquant ou trop court. Définissez un secret d'au moins 32 caractères dans .env.local"
    );
  }
  return new TextEncoder().encode(secret);
}

/** Vérifie si la double authentification est activée pour un utilisateur. */
export async function isTwoFactorEnabled(userId: string, db: Prisma.TransactionClient = prisma): Promise<boolean> {
  try {
    const row = await db.platformConfig.findUnique({
      where: { key: TWO_FACTOR_KEY_PREFIX + userId },
      select: { value: true },
    });
    if(!row)return false;
    const enabled=(row.value as {enabled?:unknown})?.enabled;
    if(typeof enabled!=="boolean")throw new Error("Configuration 2FA invalide.");
    return enabled;
  } catch (e) {
    console.warn("[2FA] Lecture du flag 2FA impossible.");
    throw e;
  }
}

/** Active ou désactive la 2FA pour un utilisateur. */
export async function setTwoFactorEnabled(userId: string, enabled: boolean): Promise<void> {
  const key = TWO_FACTOR_KEY_PREFIX + userId;
  await prisma.platformConfig.upsert({
    where: { key },
    create: {
      key,
      value: { enabled },
      description: "Double authentification (2FA) de l'utilisateur",
    },
    update: { value: { enabled } },
  });
}

/**
 * Crée un « défi » 2FA : un JWT court (10 min) lié à l'utilisateur.
 * Il est échangé contre le code OTP lors de la connexion.
 */
export async function createTwoFactorChallenge(userId: string, passwordHash:string): Promise<string> {
  const token=await new SignJWT({ purpose: "2fa" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setJti(randomBytes(16).toString("hex"))
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + 10 * 60)
    .sign(getJwtSecret());
  const key="otp:login:"+userId;
  const value={tokenHash:createHash("sha256").update(token).digest("hex"),passwordHashDigest:createHash("sha256").update(passwordHash).digest("hex"),attempts:0};
  await prisma.platformConfig.upsert({where:{key},create:{key,value,description:"Défi unique 2FA de connexion"},update:{value}});
  return token;
}

export async function consumeTwoFactorChallenge(userId:string,token:string,passwordHash:string,otp:string):Promise<boolean>{
  const key="otp:login:"+userId;
  const tokenHash=createHash("sha256").update(token).digest("hex");
  const passwordHashDigest=createHash("sha256").update(passwordHash).digest("hex");
  for(let retry=0;retry<8;retry++){
    const row=await prisma.platformConfig.findUnique({where:{key}});
    if(!row)return false;
    const value=row.value as {tokenHash?:string;passwordHashDigest?:string;attempts?:number};
    if(value.tokenHash!==tokenHash||value.passwordHashDigest!==passwordHashDigest||(value.attempts??5)>=5)return false;
    const valid=await isTwoFactorEnabled(userId)&&await verifyTwoFactorCode(userId,otp);
    const where={key,value:{equals:row.value as Prisma.InputJsonValue}};
    const changed=valid?await prisma.platformConfig.deleteMany({where}):await prisma.platformConfig.updateMany({where,data:{value:{...value,attempts:(value.attempts??5)+1}}});
    if(changed.count===1)return valid;
  }
  return false;
}
/**
 * Valide un défi 2FA et retourne l'identifiant utilisateur, ou null si invalide.
 */
export async function verifyTwoFactorChallenge(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ["HS256"],
    });
    if (payload.purpose !== "2fa" || !payload.sub) return null;
    return payload.sub as string;
  } catch (e) {
    return null;
  }
}

// ============================================================
// 2FA TOTP (Google Authenticator) — secret + vérification
// ============================================================

export interface TwoFactorProfile {
  enabled: boolean;
  /** Clé secrète base32 (reçue en clair uniquement à la création, jamais stockée en clair). */
  secret?: string;
}

interface EncryptedPayload {
  iv: string;
  data: string;
}

function masterKey(): Buffer {
  // Aucune valeur de secours : sans JWT_SECRET, le chiffrement des secrets
  // TOTP ne doit jamais se rabattre sur une clé publique/connaue.
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "JWT_SECRET est manquant ou trop court : le chiffrement des secrets 2FA est indisponible."
    );
  }
  return createHash("sha256").update(secret).digest();
}

function encryptValue(plain: string): EncryptedPayload {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64"),
    data: Buffer.concat([encrypted, tag]).toString("base64"),
  };
}

function decryptValue(payload: EncryptedPayload): string {
  const iv = Buffer.from(payload.iv, "base64");
  const combined = Buffer.from(payload.data, "base64");
  const data = combined.subarray(0, combined.length - 16);
  const tag = combined.subarray(combined.length - 16);
  const decipher = createDecipheriv("aes-256-gcm", masterKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

async function readTwoFactorProfile(userId: string, db: Prisma.TransactionClient = prisma): Promise<TwoFactorProfile> {
  try {
    const row = await db.platformConfig.findUnique({
      where: { key: TWO_FACTOR_KEY_PREFIX + userId },
      select: { value: true },
    });
    const value = (row?.value as any) || {};
    if (value.secretEnc && value.secretEnc.iv && value.secretEnc.data) {
      return { enabled: value.enabled === true, secret: decryptValue(value.secretEnc) };
    }
    // Compatibilité : ancien enregistrement en clair → retourné mais re-chiffré à la prochaine écriture
    return { enabled: value.enabled === true, secret: value.secret || "" };
  } catch (error) { throw error; }
}

/** Enregistre le profil 2FA. Le secret est CHIFFRÉ (AES-256-GCM, clé dérivée de JWT_SECRET). */
export async function saveTwoFactorProfile(userId: string, profile: TwoFactorProfile, db: Prisma.TransactionClient = prisma): Promise<void> {
  const key = TWO_FACTOR_KEY_PREFIX + userId;
  const stored: any = { enabled: profile.enabled };
  if (profile.secret) {
    stored.secretEnc = encryptValue(profile.secret);
  }
  await db.platformConfig.upsert({
    where: { key },
    create: {
      key,
      value: stored,
      description: "2FA TOTP Google Authenticator de l'utilisateur (secret chiffré)",
    },
    update: { value: stored },
  });
}

/** Retourne la clé secrète TOTP déchiffrée (vide si aucune). */
export async function getTwoFactorSecret(userId: string, db: Prisma.TransactionClient = prisma): Promise<string> {
  const profile = await readTwoFactorProfile(userId, db);
  return profile.secret || "";
}

/**
 * Prépare l'activation : génère une clé secrète TOTP et l'enregistre chiffrée
 * (état `enabled: false` tant que le code Google Authenticator n'est pas validé).
 */
export async function createTwoFactorSetup(
  userId: string,
  accountName: string
): Promise<{ secret: string; otpauthUrl: string }> {
  const existing = await readTwoFactorProfile(userId);
  if (existing.enabled) throw new Error("La 2FA est déjà activée.");
  if (!existing.secret) {
    const secret = generateTotpSecret();
    const key = TWO_FACTOR_KEY_PREFIX + userId;
    const row = await prisma.platformConfig.findUnique({where:{key}});
    if (row) {
      if ((row.value as {enabled?:boolean}).enabled) throw new Error("La 2FA est déjà activée.");
      const changed = await prisma.platformConfig.updateMany({where:{key,value:{equals:row.value as Prisma.InputJsonValue}},data:{value:{enabled:false,secretEnc:{...encryptValue(secret)}}}});
      if(changed.count!==1)throw new Error("Réessayez la configuration 2FA.");
    } else {
      await prisma.platformConfig.create({data:{key,value:{enabled:false,secretEnc:{...encryptValue(secret)}},description:"Double authentification"}});
    }
    return {secret,otpauthUrl:buildOtpauthUrl(accountName,secret)};
  }
  const secret = existing.secret;
  return { secret, otpauthUrl: buildOtpauthUrl(accountName, secret) };
}

/** Vérifie un code Google Authenticator par rapport au secret enregistré. */
export async function verifyTwoFactorCode(userId: string, code: string, db: Prisma.TransactionClient = prisma): Promise<boolean> {
  const secret = await getTwoFactorSecret(userId, db);
  if (!secret) return false;
  return verifyTotp(secret, code);
}
