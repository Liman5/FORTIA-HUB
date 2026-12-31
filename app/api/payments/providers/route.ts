import { NextResponse, type NextRequest } from "next/server";
import { listPaymentProviders } from "@/lib/modules/payments/providers";
import { configuredProviderMode, livePaymentsEnabled } from "@/lib/modules/payments/providerMode";
import { internalSandboxRuntimeAllowed } from "@/lib/modules/payments/internalSandbox";
import { getCurrentUser } from "@/lib/services/authSession";

export const dynamic = "force-dynamic";
/** Only private authorized testers can see the internal sandbox in production.
 * Never show a live/unclassified provider as configured while live is closed. */
export async function GET(req:NextRequest) {
  const user=await getCurrentUser(req).catch(()=>null);
  const pilot=await internalSandboxRuntimeAllowed(user?.id);
  const android=req.headers.get("user-agent")?.includes("FortiaAndroid/");
  const providers=listPaymentProviders().map(provider=>{
    const mode=configuredProviderMode(provider.code);
    const allowed=provider.code==="sandbox"
      ?pilot || (process.env.NODE_ENV!=="production"&&!android)
      : !android&&mode!=="unclassified"&&(mode!=="live"||livePaymentsEnabled())&&(mode!=="sandbox"||(process.env.NODE_ENV!=="production"&&!livePaymentsEnabled()));
    return {...provider,configured:provider.configured&&allowed};
  });
  return NextResponse.json({success:true,data:{providers,available:providers.filter(p=>p.configured).map(p=>p.code),internalSandbox:pilot&&providers.some(p=>p.code==="sandbox"&&p.configured)}},{headers:{"Cache-Control":"private, no-store"}});
}
