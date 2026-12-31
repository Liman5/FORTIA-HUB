/** Browser-side DTOs; all trust checks remain server-side. */
export type AccompanimentMode = "live" | "hybrid";
export type MeetingPlatform = "zoom" | "google_meet" | "whatsapp" | "other";
export type SlotTimezone = "Africa/Lome" | "UTC";
export type ReleasePolicy = "milestones" | "completion";
export type PlanSession = {
  title: string; objective: string; weekday: number; localTime: string; durationMinutes: number;
  meetingUrl: string; timezone: SlotTimezone; installment?: number;
};
export type Offer = {
  id?: string; version?: number; mode: AccompanimentMode; title: string; priceFcfa: number; description: string;
  platform: MeetingPlatform; active: boolean; releasePolicy: ReleasePolicy; sessions: PlanSession[];
};
export type SessionView = Omit<PlanSession, "timezone"> & {
  id: string; installment: number; startAt: string; endAt: string; timezone?: string;
  teacherConfirmedAt?: string | null; learnerConfirmedAt?: string | null; autoConfirmedAt?: string | null;
  evidence?: string | null; proposal?: { startAt: string; endAt: string; reason: string; proposedAt: string } | null;
};
export type InstallmentView = { number: 1 | 2; amountFcfa: number; status: "unpaid" | "reserved" | "released" | "refunded" | "settled"; releasedFcfa: number; refundedFcfa: number };
export type EnrollmentView = {
  id: string; courseId: string; courseTitle: string; learnerId: string; learnerName?: string;
  teacherId: string; role: "learner" | "teacher" | "pendingTeacher"; mode: AccompanimentMode; title: string;
  description: string; platform: MeetingPlatform; totalFcfa: number; progress: number;
  status: "awaiting_payment" | "active" | "completed" | "disputed" | "cancelled" | "reassignment_pending";
  installments: InstallmentView[]; sessions: SessionView[]; dispute?: {proposal?: {proposedAt?:string;teacherAcceptedAt?:string;learnerAcceptedAt?:string}} | null; sandboxEnabled?: boolean;
  releasePolicy?: ReleasePolicy; scheduleConfirmed?: boolean; pedagogicalConversationId?: string | null;
  scheduleHistory?: {sessionId:string;oldStartAt:string;oldEndAt:string;startAt:string;endAt:string;reason:string;changedAt:string}[];
};
export const weekdayLabel: Record<number,string> = {1:"Lundi",2:"Mardi",3:"Mercredi",4:"Jeudi",5:"Vendredi",6:"Samedi",7:"Dimanche"};
export const modeLabel: Record<AccompanimentMode, string> = { live: "En direct", hybrid: "Hybride" };
export const platformLabel: Record<MeetingPlatform, string> = { zoom: "Zoom", google_meet: "Google Meet", whatsapp: "WhatsApp", other: "Autre visioconférence" };
export const releaseLabel: Record<ReleasePolicy,string> = {milestones:"Par étape validée",completion:"À la fin de la formation"};
export const enrollmentLabel: Record<EnrollmentView["status"], string> = {
  awaiting_payment: "En attente du paiement", active: "En cours", completed: "Terminée",
  disputed: "Litige ouvert", cancelled: "Annulée", reassignment_pending: "Réaffectation en attente",
};
export const installmentLabel: Record<InstallmentView["status"], string> = {
  unpaid: "À régler", reserved: "Réservée", released: "Validée", refunded: "Remboursée", settled: "Clôturée",
};
export function fcfa(amount: number) {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(amount) + " FCFA";
}
export function localZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}
export function localInputToIso(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return "";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && isoToLocalInput(date.toISOString()) === value ? date.toISOString() : "";
}
export function isoToLocalInput(value: string) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-") + "T" + pad(date.getHours()) + ":" + pad(date.getMinutes());
}
export function localDateLabel(value: string, zone?: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date à déterminer";
  try {
    return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: zone || localZone() }).format(date);
  } catch {
    return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(date) + " UTC";
  }
}
export function splitInstallments(amount: number): [number, number] {
  const first = Math.ceil(amount / 2); return [first, amount - first];
}
export function sessionInstallment(index: number, count: number) { return index < Math.ceil(count / 2) ? 1 : 2; }
export function blankSession(from?: PlanSession): PlanSession {
  return { title: "", objective: "", weekday: from?.weekday ?? 1, localTime: from?.localTime ?? "09:00", durationMinutes: from?.durationMinutes ?? 60, meetingUrl: "", timezone: from?.timezone ?? "Africa/Lome" };
}
export function blankOffer(mode: AccompanimentMode): Offer {
  return { mode, title: mode === "live" ? "Formation en direct" : "Formation hybride", description: "", priceFcfa: 0, platform: "zoom", active: false, releasePolicy: "milestones", sessions: [blankSession(), {...blankSession(), weekday: 4}] };
}
export function validMeetingLink(url: string, platform: MeetingPlatform): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password || u.port || u.hash || !u.pathname || u.pathname === "/" || u.hostname.endsWith(".")) return false;
    const host = u.hostname.toLowerCase();
    if (platform === "zoom") return host === "zoom.us" || host.endsWith(".zoom.us") || host === "zoom.com" || host.endsWith(".zoom.com");
    if (platform === "google_meet") return host === "meet.google.com";
    if (platform === "whatsapp") return host === "chat.whatsapp.com" || host === "call.whatsapp.com" || host === "wa.me";
    return host.includes(".") && !/^\d|^\[|\.local$|\.internal$|\.localhost$/.test(host);
  } catch { return false; }
}
export function validateOffer(offer: Offer): string | null {
  if (!offer.title.trim() || offer.title.length > 150) return "Renseignez un titre de 150 caractères maximum.";
  if (!offer.description.trim() || offer.description.length > 2000) return "Décrivez le contenu de cette formule (2 000 caractères maximum).";
  if (!Number.isSafeInteger(offer.priceFcfa) || offer.priceFcfa < 2 || offer.priceFcfa > 100_000_000) return "Indiquez un tarif entier en FCFA, entre 2 et 100 000 000.";
  if (!["milestones","completion"].includes(offer.releasePolicy)) return "Choisissez la règle de versement.";
  if (offer.sessions.length < 2 || offer.sessions.length > 100) return "Planifiez entre 2 et 100 séances.";
  for (const [index, session] of offer.sessions.entries()) {
    const prefix = "Séance " + (index + 1) + " : ";
    if (!session.title.trim() || session.title.length > 150 || !session.objective.trim() || session.objective.length > 2000)
      return prefix + "précisez le titre et l'objectif.";
    if (!Number.isInteger(session.weekday) || session.weekday < 1 || session.weekday > 7 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(session.localTime) ||
        !Number.isInteger(session.durationMinutes) || session.durationMinutes < 5 || session.durationMinutes > 720 ||
        !["Africa/Lome","UTC"].includes(session.timezone))
      return prefix + "choisissez un jour, une heure et un fuseau valides, avec une durée de 5 min à 12 h.";
    if (session.meetingUrl.length > 2048 || !validMeetingLink(session.meetingUrl, offer.platform))
      return prefix + "renseignez un lien HTTPS compatible avec la plateforme.";
  }
  return null;
}
export function toOfferPayload(offer: Offer) {
  return {
    ...(offer.id ? { id: offer.id, version: offer.version } : {}),
    mode: offer.mode, title: offer.title.trim(), description: offer.description.trim(), priceFcfa: offer.priceFcfa,
    platform: offer.platform, active: offer.active, releasePolicy: offer.releasePolicy,
    sessions: offer.sessions.map(session => ({
      title: session.title.trim(), objective: session.objective.trim(), weekday: session.weekday, localTime: session.localTime,
      durationMinutes: session.durationMinutes, meetingUrl: session.meetingUrl.trim(), timezone: session.timezone,
    })),
  };
}

export function recurringSessions(days:number[],time:string,minutes:number,count:number,link:string,timezone:SlotTimezone): PlanSession[] {
  const ordered=[...new Set(days)].sort((a,b)=>a-b);
  if(!ordered.length||!Number.isSafeInteger(count)||count<2||count<ordered.length||count>100)return [];
  return Array.from({length:count},(_,i)=>({title:"Séance "+(i+1),objective:"Accompagnement sur le programme de formation.",weekday:ordered[i%ordered.length],localTime:time,durationMinutes:minutes,meetingUrl:link,timezone}));
}
