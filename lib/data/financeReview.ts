export type FinanceProvenance = {
  paymentCounts:{sandboxConfirmed:number;sandboxOther:number;liveConfirmed:number;liveOther:number;unclassified:number;free:number};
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
export type FinanceReviewResponse = {rate:number;preview:FinanceProvenance;review:FinanceReview};
