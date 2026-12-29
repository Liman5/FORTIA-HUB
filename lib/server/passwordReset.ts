import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { sendEmail, isEmailConfigured } from "@/lib/server/email";
import { rateLimitPersistent } from "@/lib/server/rateLimit";
import { AppError } from "@/lib/server/errors";
import { clearSessionCaches } from "@/lib/services/authSession";

const PREFIX = "private:password-reset:";
const VALID_FOR = 15 * 60_000;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

function sameHash(actual: string, expected: unknown): boolean {
  return typeof expected === "string" && /^[a-f0-9]{64}$/.test(expected)
    && timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(expected, "hex"));
}
function resetError(): AppError {
  return new AppError(401, "INVALID_RESET_TOKEN", "Lien de réinitialisation invalide ou expiré.");
}
function appOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (!url.username && !url.password && (url.protocol === "https:" ||
        (process.env.NODE_ENV !== "production" && url.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(url.hostname)))) return url.origin;
    } catch { /* Fixed canonical fallback, never request headers. */ }
  }
  return "https://www.fortiahub.com";
}

export async function sendResetLink(email: string): Promise<void> {
  // The per-address limit also applies to nonexistent users. Never disclose the result.
  if (await rateLimitPersistent("password-reset-email:" + digest(email), 3, VALID_FOR)) return;
  if (!isEmailConfigured()) return;
  const user = await prisma.user.findUnique({
    where: { email }, select: { id: true, email: true, passwordHash: true, isActive: true, accountStatus: true },
  });
  if (!user?.isActive || user.accountStatus !== "active") return;
  const key = PREFIX + user.id;
  const token = Buffer.from(user.id, "utf8").toString("base64url") + "." + randomBytes(32).toString("base64url");
  const value = {
    tokenHash: digest(token), passwordFingerprint: digest(user.passwordHash),
    emailHash: digest(user.email), expiresAt: Date.now() + VALID_FOR,
  };
  // One active challenge per account; a new request invalidates the previous link.
  await prisma.platformConfig.upsert({
    where: { key }, create: { key, value }, update: { value },
  });
  const link = appOrigin() + "/reset-password#token=" + encodeURIComponent(token);
  const sent = await sendEmail({
    to: user.email,
    subject: "FORTIA HUB · Réinitialisation de votre mot de passe",
    html: '<p>Vous avez demandé la réinitialisation de votre mot de passe FORTIA HUB.</p>' +
      '<p><a href="' + link + '">Choisir un nouveau mot de passe</a></p>' +
      '<p>Ce lien est personnel, utilisable une seule fois et valable pendant 15 minutes. Si vous n’êtes pas à l’origine de cette demande, ignorez cet email.</p>',
  });
  // A failed delivery must not leave that challenge valid, or delete a newer challenge.
  if (!sent) await prisma.platformConfig.deleteMany({ where: { key, value: { equals: value } } });
}

export async function consumeResetLink(token: string, password: string): Promise<void> {
  const match = /^([A-Za-z0-9_-]{1,256})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match) throw resetError();
  const userId = Buffer.from(match[1], "base64url").toString("utf8");
  if (!userId || Buffer.from(userId, "utf8").toString("base64url") !== match[1]) throw resetError();
  if (await rateLimitPersistent("password-reset-target:" + digest(userId), 8, VALID_FOR)) throw resetError();
  if (Buffer.byteLength(password, "utf8") > 72) {
    throw new AppError(400, "PASSWORD_TOO_LONG", "Le mot de passe dépasse la longueur autorisée.");
  }
  const key = PREFIX + userId;
  // Compute expensive hash before opening the transaction.
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.$transaction(async tx => {
    const challenge = await tx.platformConfig.findUnique({ where: { key } });
    const value = challenge?.value;
    if (!value || typeof value !== "object" || Array.isArray(value) ||
      typeof value.expiresAt !== "number" || value.expiresAt <= Date.now() ||
      !sameHash(digest(token), value.tokenHash)) throw resetError();
    const user = await tx.user.findUnique({ where: { id: userId },
      select: { email: true, passwordHash: true, isActive: true, accountStatus: true },
    });
    if (!user?.isActive || user.accountStatus !== "active" ||
      !sameHash(digest(user.email), value.emailHash) ||
      !sameHash(digest(user.passwordHash), value.passwordFingerprint)) throw resetError();
    // Compare and consume: a parallel request or replacement cannot reuse the same token.
    const consumed = await tx.platformConfig.deleteMany({ where: { key, value: { equals: value } } });
    if (consumed.count !== 1) throw resetError();
    const changed = await tx.user.updateMany({
      where: { id: userId, email: user.email, passwordHash: user.passwordHash, isActive: true, accountStatus: "active" },
      data: { passwordHash },
    });
    if (changed.count !== 1) throw resetError();
    await tx.session.deleteMany({ where: { userId } });
  });
  clearSessionCaches(undefined, userId);
}
