// ============================================================
// FORTIA HUB — Envoi d'e-mails transactionnels (Resend)
// ------------------------------------------------------------
// Best-effort : sans RESEND_API_KEY, aucun envoi n'est tenté et
// l'appelant continue normalement (une notification en base suffit).
// ============================================================

import { Resend } from "resend";

const apiKey = process.env.RESEND_API_KEY;
const resend = apiKey ? new Resend(apiKey) : null;
const FROM_EMAIL = process.env.SENDER_EMAIL || "Fortia Hub <onboarding@resend.dev>";

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
}

/** Envoie un e-mail. Retourne true si Resend a accepté le message. */
export async function sendEmail(input: SendEmailInput): Promise<boolean> {
  if (!resend) return false;
  const to = String(input.to || "").trim().toLowerCase();
  if (!to || !to.includes("@")) return false;
  try {
    const { data, error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: [to],
      subject: input.subject,
      html: input.html,
    });
    if (error) {
      console.warn("[EMAIL] Envoi refusé:", error);
      return false;
    }
    return !!data?.id;
  } catch (error) {
    console.warn("[EMAIL] Envoi impossible:", (error as Error)?.message);
    return false;
  }
}