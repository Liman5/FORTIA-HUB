import { NextRequest, NextResponse } from "next/server";
import { sendEmail, SENDER_EMAIL as FROM_EMAIL, isEmailConfigured } from "@/lib/server/email";
import { sendAccountEmailChallenge, consumeAccountEmailChallenge, notifyAccountSecurity, type AccountEmailPurpose } from "@/lib/services/accountEmailChallenge";
import { validateEmailFormat } from "@/lib/utils/authValidation";
import { prisma } from "@/lib/prisma";
import { supabaseEnsureAuthUser } from "@/lib/services/supabaseAuth";
import {
  createUserSession,
  setSessionCookie,
  getCurrentUser,
  SESSION_COOKIE_NAME, clearSessionCaches, clearSessionCookie,
} from "@/lib/services/authSession";
import {
  createTwoFactorChallenge, consumeTwoFactorChallenge,
  createTwoFactorSetup,
  getTwoFactorSecret,
  isTwoFactorEnabled,
  saveTwoFactorProfile,
  verifyTwoFactorChallenge,
  verifyTwoFactorCode,
} from "@/lib/services/twoFactor";
import { notifyUser } from "@/lib/services/notifyUser";
import { isRetryableDbError, withDbRetry } from "@/lib/server/dbRetry";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { isAdminEmailAllowlisted } from "@/lib/server/requireAdmin";
import { requestAccountDeletion } from "@/lib/modules/admin/platformDeletion";
import { AppError, requestIdOf, toErrorResponse, withApiRoute } from "@/lib/server/errors";
import {
  isEmailVerificationRequired,
  issueEmailOtp,
  verifyEmailOtp,
  verifyEmailVerificationToken,
  revokeIssuedEmailOtp, consumeEmailVerificationToken, EmailOtpCooldownError,
} from "@/lib/services/emailVerification";
import { logger } from "@/lib/server/logger";
import { authActionSchema } from "@/lib/validation";
import { registrationAccountType } from "@/lib/data/registrationAccount";
import { normalizeRegistrationPhone } from "@/lib/data/registrationPhone";
import { getPublishedLegalBundle, ensureLegalVersion, legalAcceptanceKey } from "@/lib/server/legal";
import { parseOrThrow } from "@/lib/validation/common";
import bcrypt from "bcryptjs";

export const dynamic = "force-dynamic";

const AUTH_ACTIONS = new Set([
  "check-email",
  "send-otp",
  "verify-otp",
  "register",
  "login",
  "delete-account",
  "verify-2fa",
  "get-2fa-status",
  "2fa-setup",
  "toggle-2fa",
  "send-security-email", "change-password",
]);

function generateOtpEmailHtml(otpCode: string) {
  return `
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Code de vérification - Fortia Hub</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #010c22; color: #ffffff;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #010c22; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 560px; background-color: #021231; border: 1px solid #1e293b; border-radius: 16px; overflow: hidden; box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5);">
          <tr>
            <td style="background-color: #011d46; padding: 32px 24px; text-align: center; border-bottom: 2px solid #D69E25;">
              <h1 style="margin: 0; color: #ffffff; font-size: 26px; font-weight: 800; letter-spacing: 1px;">
                FORTIA <span style="color: #D69E25;">HUB</span>
              </h1>
              <p style="margin: 6px 0 0 0; color: #94a3b8; font-size: 11px; text-transform: uppercase; letter-spacing: 2px; font-weight: 600;">
                LEARN. BUILD. SUCCEED.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px;">
              <h2 style="margin: 0 0 16px 0; color: #ffffff; font-size: 22px; font-weight: 700; text-align: center;">
                Code de vérification
              </h2>
              <p style="margin: 0 0 24px 0; color: #cbd5e1; font-size: 14px; line-height: 1.6; text-align: center;">
                Bonjour,<br>
                Voici votre code de vérification à 6 chiffres pour sécuriser votre inscription ou connexion sur la plateforme <strong style="color: #ffffff;">Fortia Hub</strong>.
              </p>
              <div style="background: linear-gradient(135deg, #011a3e 0%, #03245a 100%); border: 2px solid #D69E25; border-radius: 12px; padding: 24px; text-align: center; margin: 24px 0;">
                <div style="font-size: 38px; font-weight: 900; letter-spacing: 10px; color: #38bdf8; font-family: 'Courier New', Courier, monospace; text-shadow: 0 2px 10px rgba(56, 189, 248, 0.3); padding-left: 10px;">
                  ${otpCode}
                </div>
              </div>
              <div style="background-color: rgba(214, 158, 37, 0.1); border-left: 4px solid #D69E25; padding: 12px 16px; border-radius: 6px; margin-bottom: 20px;">
                <p style="margin: 0; color: #fbbf24; font-size: 13px; font-weight: 600;">
                  ⏱️ Ce code de vérification expire dans 10 minutes.
                </p>
              </div>
              <div style="background-color: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.25); padding: 12px 16px; border-radius: 8px; margin-bottom: 24px;">
                <p style="margin: 0; color: #f87171; font-size: 12px; line-height: 1.5;">
                  🔒 <strong>Avertissement de sécurité :</strong> Ne partagez JAMAIS ce code avec quiconque. L'équipe Fortia Hub ne vous demandera jamais votre code OTP.
                </p>
              </div>
              <p style="margin: 0; color: #64748b; font-size: 12px; text-align: center;">
                Si vous n'êtes pas à l'origine de cette demande, veuillez ignorer cet e-mail.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color: #010d24; padding: 20px 32px; text-align: center; border-top: 1px solid #1e293b;">
              <p style="margin: 0 0 6px 0; color: #64748b; font-size: 12px; font-weight: 600;">
                © ${new Date().getFullYear()} Fortia Hub — Plateforme Académique & Services
              </p>
              <p style="margin: 0; color: #475569; font-size: 11px;">
                Message de sécurité automatique.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;
}

// POST /api/auth - unified auth endpoint (action-based routing)
async function handlePost(request: NextRequest) {
  try {
    const body = await request.json();
    const actionName = String(body?.action || "");

    // ===== Validation centralisée + protection anti-abus =====
    // Le schéma Zod décrit chaque action ; les limites sont partagées
    // (table rate_limit_counters, repli mémoire documenté).
    if (AUTH_ACTIONS.has(actionName)) {
      parseOrThrow(authActionSchema, body);
      const scope =
        actionName === "login"
          ? "authLogin"
          : actionName === "register"
            ? "authRegister"
            : ["verify-2fa","2fa-setup","toggle-2fa","change-password","send-security-email"].includes(actionName)
              ? "authTwoFactor"
              : "authOtp";
      await enforceRateLimit(scope, request);
    }

    // ====== CHECK-EMAIL ======
    if (body.action === "check-email") {
      const { email } = body;
      const formatResult = validateEmailFormat(email);
      if (!formatResult.isValid) {
        return NextResponse.json(
          { available: false, error: formatResult.errorMessage },
          { status: 400 }
        );
      }
      const normalizedEmail = email.trim().toLowerCase();

      // Vérification dans Supabase (Prisma)
      try {
        const existingInDb = await prisma.user.findUnique({
          where: { email: normalizedEmail },
          select: { id: true },
        });
        if (existingInDb) {
          return NextResponse.json(
            {
              available: false,
              error:
                "Refusé : Cette adresse e-mail est déjà inscrite sur la plateforme. Une seule inscription est autorisée par adresse e-mail.",
            },
            { status: 400 }
          );
        }
      } catch (dbError: any) {
        console.warn("[AUTH] Base inaccessible pour la vérification d'email:", dbError?.message);
        return NextResponse.json(
          { error: "Base de données inaccessible. Impossible de vérifier l'adresse e-mail." },
          { status: 500 }
        );
      }

      return NextResponse.json({
        available: true,
        message: "Adresse e-mail disponible pour l'inscription.",
      });
    }

    // ====== SEND-OTP ======
    // ⚠️ SÉCURITÉ : le code est généré côté serveur (crypto.randomInt) et
    // n'est JAMAIS renvoyé dans la réponse. Tout code envoyé par le navigateur
    // est ignoré. Le hash salé est stocké dans platformConfig (10 min, 5 essais).
    if (body.action === "send-otp") {
      // Mode test : vérification désactivée (EMAIL_VERIFICATION_MODE=off sans RESEND_API_KEY).
      if (!isEmailVerificationRequired()) {
        return NextResponse.json({ success: true, verificationDisabled: true });
      }
      const { email } = body;
      const formatResult = validateEmailFormat(email);
      if (!formatResult.isValid) {
        return NextResponse.json(
          { success: false, error: formatResult.errorMessage },
          { status: 400 }
        );
      }

      const normalizedEmail = email.trim().toLowerCase();

      if (!isEmailConfigured()) return NextResponse.json({success:false,error:"Service de vérification indisponible."},{status:503});
      let code: string;
      try {
        code = await issueEmailOtp(normalizedEmail);
      } catch (error) {
        if(error instanceof EmailOtpCooldownError)return NextResponse.json({error:"Attendez une minute avant de demander un nouveau code."},{status:429});
        logger.error("auth_otp_issue_failed",{});
        return NextResponse.json(
          { success: false, error: "Service de vérification momentanément indisponible." },
          { status: 503 }
        );
      }

      const emailSent = await sendEmail({to:normalizedEmail, subject:"Fortia Hub : vérification de votre adresse e-mail",html:generateOtpEmailHtml(code)});
      if (!emailSent) {
        await revokeIssuedEmailOtp(normalizedEmail,code);
        return NextResponse.json({success:false,error:"Impossible d'envoyer le code. Réessayez dans quelques instants."},{status:503});
      }
      return NextResponse.json({
        success: true,
        message:
          "Si l'adresse est valide, un code de vérification à 6 chiffres vient d'être envoyé par e-mail.",
        sender: FROM_EMAIL,
        emailSent,
      });
    }

    // ====== VERIFY-OTP ======
    // Vérification à temps constant côté serveur. Message générique : on ne
    // distingue jamais « code inconnu », « expiré » ou « trop d'essais ».
    if (body.action === "verify-otp") {
      if (!isEmailVerificationRequired()) {
        return NextResponse.json({ success: true, verificationDisabled: true });
      }
      const { email, otp } = body;
      if (!email || !otp) {
        return NextResponse.json(
          { success: false, error: "L'adresse e-mail et le code de vérification sont requis." },
          { status: 400 }
        );
      }

      if (!/^\d{6}$/.test(String(otp).trim())) {
        return NextResponse.json(
          { success: false, error: "Le code de vérification doit comporter 6 chiffres." },
          { status: 400 }
        );
      }

      const result = await verifyEmailOtp(email, String(otp).trim());
      if (!result.ok) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Code de vérification invalide ou expiré. Demandez un nouveau code puis réessayez.",
          },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        message: "Adresse e-mail vérifiée.",
        verificationToken: result.verificationToken,
      });
    }

    // ====== REGISTER ======
    if (body.action === "register") {
      const { email, password, name, phone, accountType } = body;
      const safePhone=normalizeRegistrationPhone(phone);
      if(!safePhone)return NextResponse.json({error:"Numéro de téléphone invalide."},{status:400});

      const formatResult = validateEmailFormat(email);
      if (!formatResult.isValid) {
        return NextResponse.json(
          { error: `Refusé : ${formatResult.errorMessage}` },
          { status: 400 }
        );
      }

      if (!password || typeof password !== "string") {
        return NextResponse.json({ error: "Refusé : Un mot de passe est obligatoire." }, { status: 400 });
      }

      const hasMinLength = password.length >= 10;
      const hasUppercase = /[A-Z]/.test(password);
      const hasDigit = /[0-9]/.test(password);
      const hasSymbol = /[^a-zA-Z0-9]/.test(password);

      if (!hasMinLength || !hasUppercase || !hasDigit || !hasSymbol) {
        const missing: string[] = [];
        if (!hasMinLength) missing.push("au moins 10 caractères");
        if (!hasUppercase) missing.push("1 lettre majuscule (A-Z)");
        if (!hasDigit) missing.push("1 chiffre (0-9)");
        if (!hasSymbol) missing.push("1 symbole ou caractère spécial (!@#$%...)");
        return NextResponse.json(
          { error: `Refusé : Le mot de passe ne respecte pas les critères de sécurité requis. Manquant : ${missing.join(", ")}.` },
          { status: 400 }
        );
      }

      const normalizedEmail = email.trim().toLowerCase();

      // ⚠️ SÉCURITÉ : l'inscription exige un jeton signé prouvant que le code
      // reçu par e-mail a bien été validé pour CETTE adresse (30 min max).
      // Interrupteur TEMPORAIRE de phase de test : si la vérification par
      // e-mail est désactivée (EMAIL_VERIFICATION_MODE=off sans RESEND_API_KEY),
      // le jeton n'est pas exigé — comportement journalisé à chaque inscription.
      if (isEmailVerificationRequired()) {
        const verificationToken =
          typeof (body as { verificationToken?: unknown }).verificationToken === "string"
            ? String((body as { verificationToken?: unknown }).verificationToken)
            : "";
        const verifiedEmail = await verifyEmailVerificationToken(verificationToken, normalizedEmail);
        if (!verifiedEmail) {
          return NextResponse.json(
            {
              error:
                "Refusé : l'adresse e-mail n'a pas été vérifiée. Validez le code reçu par e-mail avant de créer le compte.",
            },
            { status: 400 }
          );
        }
      } else {
        logger.warn("email_verification_disabled", {
          reason: "EMAIL_VERIFICATION_MODE=off et RESEND_API_KEY absente",
        });
      }

      // ⚠️ SÉCURITÉ : une adresse réservée à l'administration ne peut pas être
      // créée par l'inscription publique (sinon un visiteur s'attribuerait les
      // droits admin simplement en connaissant l'adresse).
      const reservedAdmin =
        isAdminEmailAllowlisted(normalizedEmail) ||
        (await prisma.adminUser
          .findFirst({
            where: { email: { equals: normalizedEmail, mode: "insensitive" } },
            select: { id: true },
          })) !== null;
      if (reservedAdmin) {
        return NextResponse.json(
          {
            error:
              "Refusé : cette adresse e-mail est réservée. Utilisez une autre adresse.",
          },
          { status: 400 }
        );
      }

      // Hachage BCrypt du mot de passe
      const passwordHash = await bcrypt.hash(password, 10);

      // Enregistrement dans Supabase (Prisma)
      try {
        const existingInDb = await prisma.user.findUnique({
          where: { email: normalizedEmail },
          select: { id: true },
        });
        if (existingInDb) {
          return NextResponse.json(
            {
              error:
                "Refusé : Cette adresse e-mail est déjà inscrite sur la plateforme. Une seule inscription est autorisée par adresse e-mail.",
            },
            { status: 400 }
          );
        }

        // ⚠️ SÉCURITÉ : le type de compte envoyé par le navigateur ne doit JAMAIS
        // pouvoir créer un administrateur. Seuls les rôles publics sont acceptés ;
        // tout le reste retombe sur « buyer ».
        const safeAccountType = registrationAccountType(accountType);

        const newUser = await prisma.$transaction(async tx=>{
          const documents=await getPublishedLegalBundle(tx);
          if(body.acceptedLegal!==true||body.legalVersion!==documents.version)throw new Error("LEGAL_VERSION_CHANGED");
          await ensureLegalVersion(documents,tx);
          if(isEmailVerificationRequired() && !await consumeEmailVerificationToken(body.verificationToken,normalizedEmail,tx)) throw new Error("EMAIL_VERIFICATION_REQUIRED");
          const created=await tx.user.create({
            data:{
              email:normalizedEmail,passwordHash,name:name||normalizedEmail.split("@")[0],
              phone:safePhone,accountType:safeAccountType,
            },
          });
          await tx.platformConfig.create({data:{key:legalAcceptanceKey(created.id),value:{version:documents.version,acceptedAt:new Date().toISOString(),termsAccepted:true,privacyAcknowledged:true}}});
          return created;
        });

        // Création du compte dans Supabase Auth (best-effort) pour permettre
        // la réinitialisation de mot de passe par email ultérieurement.
        try {
          await supabaseEnsureAuthUser(newUser.email, password);
        } catch (e: any) {
          console.warn("[AUTH] Impossible de créer le compte Supabase Auth:", e?.message);
        }

        // === Session JWT (cookie HttpOnly) : connexion automatique après inscription ===
        let sessionToken: string | null = null;
        let sessionExpiresAt: Date | null = null;
        try {
          const session = await createUserSession(
            { id: newUser.id, email: newUser.email },
            request
          );
          sessionToken = session.token;
          sessionExpiresAt = session.expiresAt;
        } catch (e: any) {
          console.warn("[AUTH] Impossible de créer la session:", e?.message);
        }

        const response = NextResponse.json(
          {
            message: "Inscription réussie !",
            user: {
              id: newUser.id,
              email: newUser.email,
              name: newUser.name,
              phone: newUser.phone,
              avatar: newUser.avatar || "",
              badge: newUser.badge || "none",
              accountType: newUser.accountType,
              twoFactorEnabled: false,
            },
          },
          { status: 201 }
        );

        if (sessionToken && sessionExpiresAt) {
          setSessionCookie(response, sessionToken, sessionExpiresAt);
        }
        return response;
      } catch (dbError: any) {
        if(dbError?.message==="EMAIL_VERIFICATION_REQUIRED")return NextResponse.json({error:"Vérification e-mail expirée ou déjà utilisée."},{status:400});
        if(dbError?.message==="LEGAL_VERSION_CHANGED")return NextResponse.json({error:"Les conditions ont été mises à jour. Relisez-les avant de poursuivre."},{status:409});
        logger.warn("auth_registration_failed",{});
        return NextResponse.json(
          { error: "Base de données inaccessible. Impossible de créer le compte." },
          { status: 500 }
        );
      }
    }

    // ====== LOGIN ======
    if (body.action === "login") {
      const { email, password } = body;
      if (!email || !password) {
        return NextResponse.json(
          { error: "Connexion refusée : L'adresse e-mail et le mot de passe sont obligatoires." },
          { status: 400 }
        );
      }

      const normalizedEmail = email.trim().toLowerCase();
      // Limite par adresse ciblée, en plus de la limite par IP appliquée plus haut.
      try {
        await enforceRateLimit("authLoginEmail", request, `email:${normalizedEmail}`);
      } catch (limitError) {
        if (limitError instanceof AppError && limitError.status === 429) {
          return NextResponse.json(
            {
              error:
                "Trop de tentatives de connexion pour cette adresse. Réessayez dans quelques minutes.",
              code: "RATE_LIMITED",
            },
            { status: 429 }
          );
        }
        throw limitError;
      }
      // Connexion via Supabase (Prisma + bcrypt)
      try {
        // Lecture résiliente : si le pool est saturé (P2039), on réessaie
        // au lieu d'afficher « service momentanément indisponible ».
        const user = await withDbRetry(() =>
          prisma.user.findUnique({
            where: { email: normalizedEmail },
          })
        );

        if (!user) {
          return NextResponse.json(
            { error: "Connexion refusée : Adresse e-mail ou mot de passe incorrect." },
            { status: 401 }
          );
        }

        // Un compte sans mot de passe (import, compte social) doit être guidé
        // vers la réinitialisation — bcrypt lèverait une exception technique.
        const storedHash = String(user.passwordHash || "");
        if (!/^\$2[aby]\$/.test(storedHash)) {
          return NextResponse.json(
            {
              error:
                "Ce compte n'a pas de mot de passe défini. Utilisez « Mot de passe oublié » pour en créer un, ou contactez le support FORTIA HUB.",
            },
            { status: 401 }
          );
        }

        const passwordMatches = await bcrypt.compare(password, storedHash);
        if (!passwordMatches) {
          return NextResponse.json(
            { error: "Connexion refusée : Adresse e-mail ou mot de passe incorrect." },
            { status: 401 }
          );
        }

        // Compte suspendu, bloqué ou anonymisé : aucune session ne doit être créée.
        if (
          !user.isActive ||
          ["suspended", "blocked", "anonymized"].includes(String(user.accountStatus || ""))
        ) {
          return NextResponse.json(
            {
              error:
                user.accountStatus === "suspended"
                  ? "Connexion impossible : votre compte est temporairement suspendu. Contactez l'administration."
                  : "Connexion impossible : votre compte est bloqué. Contactez l'administration.",
              code: "ACCOUNT_BLOCKED",
            },
            { status: 403 }
          );
        }

        // === 2FA TOTP (Google Authenticator) ===
        const twoFactorEnabled = await isTwoFactorEnabled(user.id);
        if (twoFactorEnabled) {
          const challenge = await createTwoFactorChallenge(user.id,storedHash);

          return NextResponse.json({
            needsTwoFactor: true,
            twoFactorToken: challenge,
            message:
              "Authentification à deux facteurs : saisissez le code à 6 chiffres de votre application Google Authenticator.",
            emailSent: false,
          });
        }

        // === Session JWT (cookie HttpOnly) ===
        let sessionToken: string | null = null;
        let sessionExpiresAt: Date | null = null;
        try {
          const session = await createUserSession(
            { id: user.id, email: user.email },
            request, {passwordHash:storedHash,twoFactorEnabled:false}
          );
          sessionToken = session.token;
          sessionExpiresAt = session.expiresAt;
        } catch (e: any) {
          console.warn("[AUTH] Impossible de créer la session:", e?.message);
        }

        if(!sessionToken||!sessionExpiresAt)return NextResponse.json({error:"Impossible de créer la session. Reconnectez-vous."},{status:503});
        const response = NextResponse.json({
          message: "Connexion réussie !",
          user: {
            id: user.id,
            email: user.email,
            name: user.name,
            phone: user.phone,
            avatar: user.avatar || "",
            badge: user.badge || "none",
            accountType: user.accountType,
            kycStatus: user.kycStatus || "non_soumis",
            twoFactorEnabled: false,
          },
        });

        // Notification de sécurité : nouvelle connexion au compte.
        await notifyUser(user.id, {
          title: "Nouvelle connexion à votre compte",
          message: `Connexion réussie le ${new Date().toLocaleString("fr-FR")}. Si ce n'était pas vous, changez votre mot de passe immédiatement.`,
          type: "info",
          linkTab: "member",
        }).catch(() => null);

        if (sessionToken && sessionExpiresAt) {
          setSessionCookie(response, sessionToken, sessionExpiresAt);
        }
        return response;
      } catch (dbError: any) {
        // Journalisation précise (code Prisma) pour diagnostiquer sans deviner.
        const code = String(dbError?.code || "");
        console.error("[AUTH] Échec technique de la connexion:", {
          code,
          message: dbError?.message,
        });

        if (isRetryableDbError(dbError)) {
          return NextResponse.json(
            {
              error:
                "Le serveur est momentanément très sollicité. Réessayez dans quelques secondes — vos identifiants n'ont pas été refusés.",
              code: "SERVER_BUSY",
            },
            { status: 503 }
          );
        }

        return NextResponse.json(
          {
            error:
              "Connexion impossible pour une raison technique. Réessayez, puis contactez le support FORTIA HUB si le problème persiste.",
            code: code || "AUTH_ERROR",
          },
          { status: 500 }
        );
      }
    }

    // ====== DELETE-ACCOUNT (demande différée 7 jours) ======
    if (body.action === "delete-account") {
      // Identité imposée par la session : l'email du body n'est jamais utilisé.
      const currentUser = await getCurrentUser(request).catch(() => null);
      if (!currentUser) {
        return NextResponse.json(
          { success: false, error: "Authentification requise." },
          { status: 401 }
        );
      }
      const result = await requestAccountDeletion({
        userId: currentUser.id,
        origin: "user",
        reason: body.reason,
      });
      return NextResponse.json({
        success: true,
        requestedAt: result.requestedAt,
        deleteAt: result.deleteAt,
        alreadyRequested: result.alreadyRequested,
        message:
          "Demande enregistrée. La suppression définitive interviendra après un délai de rétention de 7 jours minimum.",
      });
    }

    // ====== VERIFY-2FA ======
    // Deuxième étape de connexion : l'utilisateur envoie le code de sécurité
    // reçu par e-mail + le défi JWT reçu lors du login. Si tout est valide,
    // la session est créée et l'utilisateur accède enfin à son compte.
    if (body.action === "verify-2fa") {
      const { token, otp } = body;
      if (!token || !otp) {
        return NextResponse.json(
          { success: false, error: "Le code de sécurité et la session 2FA sont requis." },
          { status: 400 }
        );
      }
      if (!/^\d{6}$/.test(String(otp).trim())) {
        return NextResponse.json(
          { success: false, error: "Le code de sécurité doit comporter exactement 6 chiffres." },
          { status: 400 }
        );
      }

      const userId = await verifyTwoFactorChallenge(token);
      if (!userId) {
        return NextResponse.json(
          { success: false, error: "Session 2FA invalide ou expirée. Veuillez vous reconnecter." },
          { status: 401 }
        );
      }

      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user) {
        return NextResponse.json(
          { success: false, error: "Compte introuvable." },
          { status: 404 }
        );
      }
      if (!user.isActive || ["suspended", "blocked", "anonymized"].includes(String(user.accountStatus || ""))) {
        return NextResponse.json(
          { success: false, error: "Connexion impossible : ce compte n'est pas actif.", code: "ACCOUNT_BLOCKED" },
          { status: 403 }
        );
      }

      if (!await consumeTwoFactorChallenge(user.id,token,user.passwordHash||"",String(otp).trim()))
        return NextResponse.json({error:"Code Google Authenticator incorrect ou session 2FA expirée. Reconnectez-vous si nécessaire."},{status:401});
      // Session JWT (cookie HttpOnly)
      let sessionToken: string | null = null;
      let sessionExpiresAt: Date | null = null;
      try {
        const session = await createUserSession({ id: user.id, email: user.email }, request,{passwordHash:user.passwordHash,twoFactorEnabled:true});
        sessionToken = session.token;
        sessionExpiresAt = session.expiresAt;
      } catch (e: any) {
        console.warn("[2FA] Impossible de créer la session:", e?.message);
      }

      if(!sessionToken||!sessionExpiresAt)return NextResponse.json({error:"Impossible de créer la session. Reconnectez-vous."},{status:503});
      const response = NextResponse.json({
        success: true,
        message: "Authentification à deux facteurs validée !",
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          phone: user.phone,
          avatar: user.avatar || "",
          badge: user.badge || "none",
          accountType: user.accountType,
          kycStatus: user.kycStatus || "non_soumis",
          twoFactorEnabled: true,
        },
      });

      // Notification de sécurité : connexion validée par 2FA.
      await notifyUser(user.id, {
        title: "Connexion validée (2FA)",
        message: `Connexion sécurisée le ${new Date().toLocaleString("fr-FR")}. Si ce n'était pas vous, changez votre mot de passe immédiatement.`,
        type: "info",
        linkTab: "member",
      }).catch(() => null);

      if (sessionToken && sessionExpiresAt) {
        setSessionCookie(response, sessionToken, sessionExpiresAt);
      }
      return response;
    }

    // ====== GET-2FA-STATUS ======
    // Retourne l'état 2FA de l'utilisateur connecté (paramètres membre).
    if (body.action === "get-2fa-status") {
      const current = await getCurrentUser(request);
      if (!current) {
        return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
      }
      const enabled = await isTwoFactorEnabled(current.id);
      return NextResponse.json({ twoFactorEnabled: enabled });
    }

    // ====== 2FA-SETUP (Google Authenticator) ======
    // Génère la clé secrète TOTP (QR + clé à copier) SANS jamais la transmettre
    // à un service tiers : le QR est généré dans le navigateur à partir de
    // l'URL otpauth. Si la 2FA est déjà active, aucun secret n'est renvoyé.
    if (body.action === "2fa-setup") {
      const current = await getCurrentUser(request);
      if (!current) {
        return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
      }

      const sessionToken=request.cookies.get(SESSION_COOKIE_NAME)?.value;
      if(!sessionToken)return NextResponse.json({error:"Non authentifié."},{status:401});
      await enforceRateLimit("authTwoFactor",request,current.id);
      const result=await prisma.$transaction(async tx=>{
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${current.id} FOR UPDATE`;
        const session=await tx.session.findUnique({where:{token:sessionToken},select:{userId:true,expiresAt:true}});
        if(!session||session.userId!==current.id||session.expiresAt.getTime()<=Date.now())return {state:"session"} as const;
        const member=await tx.user.findUnique({where:{id:current.id},select:{email:true,passwordHash:true,isActive:true,accountStatus:true}});
        if(!member||member.email!==current.email||!member.isActive||["blocked","suspended","anonymized"].includes(member.accountStatus))return {state:"session"} as const;
        if(!member.passwordHash||!await bcrypt.compare(body.currentPassword,member.passwordHash))return {state:"password"} as const;
        if(await isTwoFactorEnabled(current.id,tx))return {state:"enabled"} as const;
        const setup=await createTwoFactorSetup(current.id,current.email,tx);
        return {state:"ok",...setup} as const;
      });
      if(result.state==="session")return NextResponse.json({error:"Session expirée. Reconnectez-vous."},{status:401});
      if(result.state==="password")return NextResponse.json({error:"Mot de passe actuel incorrect."},{status:400});
      if(result.state==="enabled")return NextResponse.json({error:"La double authentification est déjà activée."},{status:409});
      return NextResponse.json({success:true,secret:result.secret,otpauthUrl:result.otpauthUrl},{headers:{"Cache-Control":"private,no-store"}});
    }

    // ====== TOGGLE-2FA (TOTP Google Authenticator) ======
    // Activation : le code doit correspondre à l'application Google Authenticator
    // (la clé secrète est déjà enregistrée par `2fa-setup`). Désactivation :
    // vérifie le code courant avant de retirer le secret.
    if (["send-security-email","toggle-2fa","change-password"].includes(body.action)) {
      const current = await getCurrentUser(request);
      const sessionToken=request.cookies.get(SESSION_COOKIE_NAME)?.value;
      if (!current || !sessionToken) return NextResponse.json({error:"Non authentifié."},{status:401});
      await enforceRateLimit("authTwoFactor",request,current.id);

      if(body.action==="send-security-email"){
        const purpose=body.purpose as AccountEmailPurpose;
        if(purpose!=="change-password")return NextResponse.json({error:"Utilisez votre application Authenticator pour la 2FA."},{status:400});
        const sent=await sendAccountEmailChallenge(current,sessionToken,purpose);
        return sent? NextResponse.json({success:true}):NextResponse.json({error:"Envoi indisponible. Attendez une minute puis réessayez."},{status:503});
      }

      const purpose:AccountEmailPurpose=body.action==="change-password"?"change-password":body.enabled?"enable-2fa":"disable-2fa";
      const passwordHash=purpose==="change-password"?await bcrypt.hash(body.password,10):null;
      const result=await prisma.$transaction(async tx=>{
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${current.id} FOR UPDATE`;
        const session=await tx.session.findUnique({where:{token:sessionToken},select:{userId:true,expiresAt:true}});
        if(!session||session.userId!==current.id||session.expiresAt.getTime()<=Date.now())return "session";
        const member=await tx.user.findUnique({where:{id:current.id},select:{email:true,passwordHash:true,isActive:true,accountStatus:true}});
        if(!member||member.email!==current.email||!member.isActive||["blocked","suspended","anonymized"].includes(member.accountStatus))return "session";
        if(!member.passwordHash||!await bcrypt.compare(body.currentPassword,member.passwordHash))return "password";
        if(purpose!=="change-password"){
          const enabled=await isTwoFactorEnabled(current.id,tx);
          if(enabled===(purpose==="enable-2fa"))return "state";
          if(!await verifyTwoFactorCode(current.id,body.otp,tx))return "totp";
        }
        if(purpose==="change-password"&&!await consumeAccountEmailChallenge(tx,current.id,current.email,sessionToken,purpose,body.emailOtp))return "email";
        if(purpose==="change-password"){
          const changed=await tx.user.updateMany({where:{id:current.id,passwordHash:member.passwordHash},data:{passwordHash:passwordHash!}});
          if(changed.count!==1)throw new AppError(409,"PASSWORD_CHANGED","Le mot de passe a déjà changé.");
          await tx.session.deleteMany({where:{userId:current.id}});
          await tx.platformConfig.deleteMany({where:{OR:[{key:{startsWith:`otp:account:${current.id}:`}},{key:"otp:login:"+current.id}]}});
        } else {
          await saveTwoFactorProfile(current.id,{enabled:body.enabled,secret:body.enabled?await getTwoFactorSecret(current.id,tx):""},tx);
          await tx.platformConfig.deleteMany({where:{key:"otp:login:"+current.id}});
        }
        return "ok";
      });
      if(result!=="ok"){
        const messages={session:"Session expirée. Reconnectez-vous.",password:"Mot de passe actuel incorrect.",state:"La configuration 2FA a déjà changé.",totp:"Code Google Authenticator incorrect.",email:"Code e-mail invalide, expiré ou déjà utilisé."};
        return NextResponse.json({error:messages[result as keyof typeof messages]},{status:result==="session"?401:400});
      }
      if(purpose==="change-password"){
        clearSessionCaches(undefined,current.id);
        await notifyAccountSecurity(current.email,"Votre mot de passe a été modifié. Les autres sessions ont été fermées.").catch(()=>null);
        const response=NextResponse.json({success:true,message:"Mot de passe modifié. Reconnectez-vous."});
        clearSessionCookie(response);
        return response;
      }
      const message=body.enabled?"Authentification à deux facteurs activée.":"Authentification à deux facteurs désactivée.";
      await notifyUser(current.id,{title:"Sécurité du compte",message,type:"info",linkTab:"member"}).catch(()=>null);
      await notifyAccountSecurity(current.email,message).catch(()=>null);
      return NextResponse.json({success:true,twoFactorEnabled:!!body.enabled,message});
    }

    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (err: unknown) {
    return toErrorResponse(err, {
      requestId: requestIdOf(request),
      route: request.nextUrl.pathname,
      method: request.method,
    });
  }
}

export const POST = withApiRoute(handlePost);
