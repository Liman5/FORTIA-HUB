export const ASSISTANCE_CATEGORIES = {
  account: "Mon compte",
  purchase: "Achat ou paiement",
  training: "Ma formation",
  dispute: "Litige de formation",
  other: "Autre question",
} as const;
export type AssistanceCategory = keyof typeof ASSISTANCE_CATEGORIES;
export type AssistanceRole = "learner" | "instructor" | "staff";
export const MAX_ASSISTANCE_ATTACHMENT = 2 * 1024 * 1024;
export const ASSISTANCE_MIME_TYPES = ["image/jpeg","image/png","image/webp","application/pdf"] as const;
export type AssistanceMime = (typeof ASSISTANCE_MIME_TYPES)[number];
export type AssistanceCase = {
  id: string;
  category: AssistanceCategory;
  subject: string;
  enrollmentId: string | null;
  purchaseCourseId?: string | null;
  purchaseOrderId?: string | null;
  status: "open" | "closed";
  role: AssistanceRole;
  lastSenderRole: AssistanceRole;
  createdAt: string;
  updatedAt: string;
  invited: boolean;
  canInvite: boolean;
  canWrite: boolean;
  canClose: boolean;
  instructorShared: boolean;
  disputeState: "none" | "open" | "resolved" | "unknown";
  closureReason: string | null;
  ownerName?: string;
};
export type AssistanceEntry = {
  id: string;
  kind: "message" | "evidence" | "system";
  role: AssistanceRole;
  mine: boolean;
  body: string;
  shared: boolean;
  attachment: {name: string; mime: string; size: number} | null;
  createdAt: string;
};
export const ASSISTANCE_ROLE_LABELS: Record<AssistanceRole,string> = {
  learner: "Client", instructor: "Formateur", staff: "Assistance Fortia",
};
export function isAssistanceCategory(value: unknown): value is AssistanceCategory {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ASSISTANCE_CATEGORIES, value);
}
export function isAssistanceId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
}
export function isAssistanceMime(value: unknown): value is AssistanceMime {
  return typeof value === "string" && (ASSISTANCE_MIME_TYPES as readonly string[]).includes(value);
}

/** One private messaging surface, separate data channels and safe legacy URLs. */
export function assistanceMessagesHref(source?:Pick<URLSearchParams,"get">) {
  const params=new URLSearchParams({section:"assistance"});
  if(source){
    const candidate=source.get("c")||source.get("case");
    if(isAssistanceId(candidate))params.set("c",candidate.toLowerCase());
    const enrollment=source.get("enrollmentId");
    if(isAssistanceId(enrollment))params.set("enrollmentId",enrollment.toLowerCase());
    if(source.get("dispute")==="1")params.set("dispute","1");
    const course=source.get("courseId");
    if(isAssistanceId(course)&&source.get("purchaseIssue")==="1"){params.set("courseId",course.toLowerCase());params.set("purchaseIssue","1");}
    if(source.get("new")==="1")params.set("new","1");
  }
  return "/messages?"+params.toString();
}
