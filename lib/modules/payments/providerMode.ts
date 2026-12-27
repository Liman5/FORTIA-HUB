// Classification server-only at checkout creation; never infer historic provider rows as live.
import { saspayBaseUrl } from "./providers/saspay";
export type FortiaPaymentMode = "sandbox" | "live" | "unclassified";
export function livePaymentsEnabled(): boolean { return process.env.PAYMENTS_LIVE_ENABLED === "true"; }
export function configuredProviderMode(provider: string): FortiaPaymentMode {
  if(provider === "sandbox") return "sandbox";
  const key=String(({saspay:process.env.SASPAY_SECRET_KEY,stripe:process.env.STRIPE_SECRET_KEY,paystack:process.env.PAYSTACK_SECRET_KEY,flutterwave:process.env.FLUTTERWAVE_SECRET_KEY} as Record<string,string|undefined>)[provider]||"");
  if(provider==="saspay") {
    let host="";try{host=new URL(saspayBaseUrl()).hostname;}catch{}
    if(host==="sandbox-api.saspay.me" && /^sk_test_/.test(key))return "sandbox";
    return host==="api.saspay.me"&&/^sk_live_/.test(key)?"live":"unclassified";
  }
  if(provider==="stripe" || provider==="paystack") return /^sk_test_/.test(key)?"sandbox":/^sk_live_/.test(key)?"live":"unclassified";
  if(provider==="flutterwave")return /^FLWSECK_TEST-/i.test(key)?"sandbox":/^FLWSECK-/i.test(key)?"live":"unclassified";
  return "unclassified";
}
export function recordedPaymentMode(payment:{provider:string;gatewayResponse:unknown}):FortiaPaymentMode{
 if(payment.provider==="sandbox")return "sandbox";
 if(!["saspay","stripe","paystack","flutterwave"].includes(payment.provider))return "unclassified";
 const marker=(payment.gatewayResponse as {fortiaPaymentMode?:unknown}|null)?.fortiaPaymentMode;
 return marker==="live"||marker==="sandbox"?marker:"unclassified";
}
