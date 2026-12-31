/** Client-facing contract: no local authorization or financial state mutation. */
export type Mode = "live" | "hybrid";
export type Platform = "zoom" | "google_meet" | "whatsapp" | "other";
export type WeeklySession = {
  id: string; title: string; objective: string; weekday: number; localTime: string; durationMinutes: number;
  timezone: string; installment: 1 | 2;
};
export type Session = WeeklySession & {
  startAt: string; endAt: string; meetingUrl?: string | null;
  teacherConfirmedAt?: string | null; learnerConfirmedAt?: string | null; autoConfirmAfter?: string | null;
  autoConfirmedAt?: string | null; evidence?: string | null; evidenceVerifiedAt?: string | null;
  proposal?: {startAt: string; endAt: string; reason: string; proposedAt: string} | null;
};
export type Offer = {
  id: string; version: number; courseId: string; mode: Mode; title: string; description: string;
  priceFcfa: number; platform: Platform; active: boolean; releasePolicy: "milestones" | "completion"; sessions: WeeklySession[];
};
export type OfferResponse = {offers: Offer[]; enabled: boolean; sandboxEnabled: boolean; owner?: boolean; baseAvailable?: boolean};
export type Installment = {
  number: 1 | 2; amountFcfa: number; status: "unpaid" | "reserved" | "released" | "refunded" | "settled";
  releasedFcfa: number; refundedFcfa: number; feeFcfa: number;
};
export type Dispute = {
  reason: string; openedAt: string; openedBy: string; sessionId?: string;
  proposal?: { decision: "resume" | "refund" | "reassign"; reason: string; refundFcfa?: number;
    newTeacherId?: string; newTeacherName?: string; proposedBy: string; proposedAt: string; approvedAt?: string; learnerAcceptedAt?: string; teacherAcceptedAt?: string} | null;
  resolvedAt?: string | null; resolution?: string;
};
export type ScheduleHistoryEntry = {sessionId: string; oldStartAt: string; oldEndAt: string; startAt: string; endAt: string; reason: string; reasonCode?: string; changedAt: string};
export type Enrollment = {
  id: string; courseId: string; courseTitle: string; courseSlug: string; learnerId: string; teacherId: string;
  role: "learner" | "teacher" | "admin" | "pendingTeacher"; mode: Mode; title: string; description: string;
  platform: Platform; totalFcfa: number; progress: number;
  status: "awaiting_payment" | "active" | "completed" | "disputed" | "cancelled" | "reassignment_pending";
  installments: Installment[]; sessions: Session[]; dispute?: Dispute | null;
  sandboxEnabled: boolean; sandbox: boolean; hybridAccess?: boolean;
  scheduleConfirmed: boolean; mutualProgress: number; autoConfirmedCount: number; videoProgress?: number; releasePolicy: "milestones" | "completion";
  payableInstallment?: 1 | 2 | null; teacherName?: string; pedagogicalConversationId?: string | null; scheduleHistory?: ScheduleHistoryEntry[];

};
export type LearnerAction =
  | {action: "sandbox_pay"; installment: 1 | 2}
  | {action: "learner_confirm"; sessionId: string}
  | {action: "accept_reschedule" | "decline_reschedule"; sessionId: string; proposalId: string}
  | {action: "report_issue"; sessionId?: string; reason: string}
  | {action: "accept_reassignment" | "decline_reassignment"; proposalId: string};

export const protectionRoute = "/formation-accompagnee";
export const detailRoute = (id: string) => protectionRoute + "/" + encodeURIComponent(id);
export const protectionApi = "/api/academy/protection";
export const enrollmentApi = protectionApi + "/enrollments";

export const modeLabel = (mode: Mode) => mode === "hybrid" ? "Formation hybride" : "Formation en direct";
export function platformLabel(platform: Platform): string {
  const names = {zoom: "Zoom", google_meet: "Google Meet", whatsapp: "WhatsApp", other: "Autre plateforme"};
  return names[platform] || "Visioconférence";
}
export const enrollmentLabel = (status: Enrollment["status"]) => ({
  awaiting_payment: "En attente de paiement", active: "En cours", completed: "Terminée",
  disputed: "Litige en cours", cancelled: "Annulée", reassignment_pending: "Changement proposé"
}[status] || "Statut indisponible");
export const installmentLabel = (status: Installment["status"]) => ({
  unpaid: "À régler", reserved: "Réservée", released: "Libérée", refunded: "Remboursée", settled: "Clôturée"
}[status] || "Statut indisponible");
export const amountLabel = (fcfa: number) =>
  Number.isSafeInteger(fcfa) && fcfa >= 0 ? new Intl.NumberFormat("fr-FR", {maximumFractionDigits: 0}).format(fcfa) + " FCFA" : "Montant indisponible";
export const progressValue = (value: number) => Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 0;
export function weeklySchedule(session: WeeklySession): string {
  const days = ["lundi","mardi","mercredi","jeudi","vendredi","samedi","dimanche"];
  if (!Number.isInteger(session.weekday) || session.weekday < 1 || session.weekday > 7 ||
      !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(session.localTime) || !session.timezone ||
      !Number.isInteger(session.durationMinutes) || session.durationMinutes < 5 || session.durationMinutes > 720) return "Horaire indisponible";
  const hours = Math.floor(session.durationMinutes / 60), mins = session.durationMinutes % 60;
  return days[session.weekday - 1] + " · " + session.localTime.replace(":", " h ") + " · " +
    [hours ? hours + " h" : "", mins ? mins + " min" : ""].filter(Boolean).join(" ") + " (" + session.timezone + ")";
}
export function formatSessionDate(startAt: string, endAt: string, timezone: string): string {
  try {
    const start = new Date(startAt), end = new Date(endAt);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start || !timezone) return "Horaire indisponible";
    const date = new Intl.DateTimeFormat("fr-FR", {timeZone: timezone, dateStyle: "medium", timeStyle: "short"});
    const range = typeof date.formatRange === "function" ? date.formatRange(start,end) : date.format(start) + " – " + date.format(end);
    return range + " (" + timezone + ")";
  } catch { return "Horaire indisponible"; }
}
export function formatEventDate(date?: string | null): string {
  if (!date) return "";
  try { return new Intl.DateTimeFormat("fr-FR", {dateStyle: "medium", timeStyle: "short"}).format(new Date(date)); }
  catch { return ""; }
}
export function safeMeetingUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
const paid = (i?: Installment) => i?.status === "reserved" || i?.status === "released";
export const hasConfirmedSession = (session: Session) =>
  Boolean(session.teacherConfirmedAt && (session.learnerConfirmedAt || session.autoConfirmedAt));
export const hasOpenDispute = (enrollment: Enrollment) =>
  enrollment.status === "disputed" || enrollment.status === "reassignment_pending" || Boolean(enrollment.dispute && !enrollment.dispute.resolvedAt);
export function meetingFor(enrollment: Enrollment, session: Session): string | null {
  if (enrollment.role !== "learner" || enrollment.sandboxEnabled !== true || enrollment.status !== "active" || !enrollment.scheduleConfirmed || hasOpenDispute(enrollment) ||
      session.proposal || hasConfirmedSession(session) || !paid(enrollment.installments.find(i => i.number === session.installment))) return null;
  // An absent link is deliberate: never reconstruct a meeting URL from the public offer.
  return safeMeetingUrl(session.meetingUrl);
}
export function canConfirm(enrollment: Enrollment, session: Session): boolean {
  return enrollment.role === "learner" && enrollment.sandboxEnabled === true && enrollment.status === "active" && enrollment.scheduleConfirmed && !hasOpenDispute(enrollment) &&
    Boolean(session.teacherConfirmedAt && !session.learnerConfirmedAt && !session.autoConfirmedAt && !session.proposal) &&
    paid(enrollment.installments.find(i => i.number === session.installment));
}
export function nextPayable(enrollment: Enrollment): Installment | undefined {
  if (enrollment.role !== "learner" || enrollment.sandbox !== true || enrollment.sandboxEnabled !== true || hasOpenDispute(enrollment) ||
    !["awaiting_payment", "active"].includes(enrollment.status)) return undefined;
  if (enrollment.payableInstallment !== 1 && enrollment.payableInstallment !== 2) return undefined;
  return enrollment.installments.find(i => i.number === enrollment.payableInstallment && i.status === "unpaid");
}
export const assistanceHref = (enrollment: Enrollment) => "/assistance?" + new URLSearchParams({
  enrollmentId: enrollment.id, ...(hasOpenDispute(enrollment) ? {dispute: "1"} : {})
}).toString();
export class ProtectionRequestError extends Error {
  constructor(public status: number, message: string) { super(message); this.name = "ProtectionRequestError"; }
}
export async function protectionRequest<T>(url: string, options: {body?: unknown; signal?: AbortSignal} = {}): Promise<T> {
  const response = await fetch(url, {
    method: options.body === undefined ? "GET" : "POST",
    cache: "no-store", credentials: "same-origin", signal: options.signal,
    ...(options.body === undefined ? {} : {headers: {"Content-Type": "application/json"}, body: JSON.stringify(options.body)})
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const message = response.status >= 500 ? "Service temporairement indisponible. Réessayez." :
      response.status === 401 ? "Veuillez vous reconnecter." :
      response.status === 403 || response.status === 404 ? "Ce contenu n’est pas accessible à votre compte." :
      typeof data?.error === "string" ? data.error :
      typeof data?.error?.message === "string" ? data.error.message :
      typeof data?.message === "string" ? data.message : "La demande n’a pas pu être enregistrée.";
    throw new ProtectionRequestError(response.status, message);
  }
  return data as T;
}
