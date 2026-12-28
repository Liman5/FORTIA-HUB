/** A canonical owner always wins; only a missing owner can use nonblank legacy email. */
export function professionalOwnsStore(store:{vendorId?:string|null;ownerEmail?:string|null},user:{id:string;email?:string|null}){
  if(store.vendorId!=null)return !!user.id&&store.vendorId===user.id;
  const legacy=store.ownerEmail?.trim().toLowerCase()||"", email=user.email?.trim().toLowerCase()||"";
  return !!legacy&&!!email&&legacy===email;
}
export const saleLabels = {
  pending: "En attente",
  blocked: "Bloqué",
  available: "Libéré",
  refunded: "Remboursé",
  paid: "Payé",
  rejected: "Rejeté",
  reconciliation: "À rapprocher",
  historical: "Historique",
};
export type LedgerRow = {
  resourceId?:string;
  id: string;
  ref: string;
  kind: "course" | "product";
  nature: "sale" | "payout" | "refund";
  paymentMode?: "sandbox" | "live" | "unclassified";
  state: keyof typeof saleLabels;
  title: string;
  at: string;
  until?: number;
  gross: number;
  fee: number;
  net: number;
  customer?: string;
  store?: string;
};
export type ProData = {
  publications: { id: string; title: string; kind: string }[];
  name: string;
  kyc: boolean;
  rate: number;
  stores: { id: string; name: string; status: string; available: number; reconciliationRequired: boolean; historicalExcluded: number; destination?: import("./walletPayout").WalletDestination | null }[];
  withdrawalsEnabled?: boolean;
  centers: { id: string; name: string; status: string }[];
  counts: { product: number; course: number; students: number };
  storage: {
    capacity: number;
    used: number;
    products: number;
    retained: number;
    files: number;
  };
  rows: LedgerRow[];
};
