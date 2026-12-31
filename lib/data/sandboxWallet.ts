export const sandboxWalletCurrencies=["USD","XOF"] as const;
export type SandboxWalletCurrency=typeof sandboxWalletCurrencies[number];
export const simulationDestinations=["Mixx by Yas","Flooz","Wave","Orange Money","MTN MoMo","Airtel Money"] as const;
export type SandboxPayout={id:string;currency:SandboxWalletCurrency;amountMinor:number;status:"pending"|"simulated_paid"|"rejected";destination:string;requestedAt:string;reviewedAt?:string|null;reviewReason?:string|null};
export type SandboxCredit={id:string;ref:string;title:string;currency:SandboxWalletCurrency;gross:number;fee:number;net:number;source:"provider-sandbox"|"admin-attested"|"protection";at:string};
export type SandboxWalletBalance={currency:SandboxWalletCurrency;earned:number;pending:number;paid:number;available:number;overdrawn:boolean};
export type SandboxWalletData={enabled:boolean;balances:SandboxWalletBalance[];credits:SandboxCredit[];payouts:SandboxPayout[]};
export type SandboxReviewCandidate={paymentId:string;orderNumber:string;provider:string;currency:"USD";amountMinor:number;netMinor:number;confirmedAt:string;attested:boolean;attestedAt?:string|null;reason?:string|null};
