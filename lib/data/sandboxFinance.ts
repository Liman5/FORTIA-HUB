// Only the administration's virtual finance laboratory uses this type.
// Every value is a whole XOF amount, never dollars or USD cents.
export const RESET_SIMULATION_CONFIRM = "REINITIALISER LA SIMULATION";
export const sandboxActions = ["reset","sale","block","unblock","release","refundHold","refundAvailable","requestPayout","approvePayout","rejectPayout"] as const;
export type SandboxAction = typeof sandboxActions[number];
export type SandboxState = {
  epoch: number;
  revision: number;
  initial: number;
  credited: number;
  available: number;
  held: number;
  blocked: number;
  payoutPending: number;
  payoutPaid: number;
  refunded: number;
  updatedAt: string | null;
};
export const sandboxActionLabels: Record<SandboxAction,string> = {
  reset:"Initialiser la simulation",
  sale:"Simuler une vente (fonds en retenue)",
  block:"Simuler un blocage",
  unblock:"Simuler la levée du blocage",
  release:"Simuler la libération",
  refundHold:"Simuler un remboursement sur retenue",
  refundAvailable:"Simuler un remboursement sur solde",
  requestPayout:"Simuler une demande de retrait",
  approvePayout:"Simuler un retrait validé",
  rejectPayout:"Simuler un retrait refusé"
};
export type SandboxAuditEntry = {id:string; action:SandboxAction;amount:number;reason:string;at:string;revision:number};
export type SandboxPreview = {
  paymentCounts:{sandboxConfirmed:number;sandboxOther:number;unclassified:number;free:number};
  demoStores:number;
  demoRecordedMinorUsd:number;
  unclassifiedStores:number;
  unclassifiedRecordedMinorUsd:number;
};
export type FinanceReview = {
  refunds:{id:string;orderNumber:string;provider:string;status:string;currency:string;amountMinor:number;reason:string;at:string}[];
  holds:{id:string;store:string;orderNumber:string;state:string;netMinorUsd:number;until:number}[];
  invalidHolds:number;
  courseHolds:{id:string;course:string;orderNumber:string;state:string;netMinorUsd:number;until:number|null}[];
  payouts:{id:string;store:string;status:string;amountUsd:number;amountFcfa:number;at:string}[];
};
export type SandboxFinanceResponse = {scope:string|null;professionals:{id:string;name:string}[];state:SandboxState; events:SandboxAuditEntry[]; rate:number; preview:SandboxPreview; review:FinanceReview};
