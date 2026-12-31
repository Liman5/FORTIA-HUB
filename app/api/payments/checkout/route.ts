import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { internalSandboxRuntimeAllowed } from "@/lib/modules/payments/internalSandbox";
import { confirmPilotCheckout } from "@/lib/modules/payments/pilotCheckout";
import { createOrder } from "@/lib/modules/payments/orders";
import { resolveOrderItems } from "@/lib/modules/payments/pricing";
import { startPayment } from "@/lib/modules/payments/payments";
import { configuredProviderMode,livePaymentsEnabled } from "@/lib/modules/payments/providerMode";
import { createReturnToken } from "@/lib/modules/payments/returnToken";
import {
  getDefaultProviderCode,
  getPaymentProvider,
} from "@/lib/modules/payments/providers";
import { checkoutSchema } from "@/lib/validation";
import { parseOrThrow } from "@/lib/validation/common";
import { AppError, unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";

export const dynamic = "force-dynamic";

/**
 * POST /api/payments/checkout
 * • Entrées validées par Zod (aucun montant client utilisé).
 * • Commande gratuite → droits accordés immédiatement.
 * • Commande payante → tentative de paiement + redirection fournisseur.
 */
export const POST = withApiRoute(async (req: NextRequest) => {
  const user = await getCurrentUser(req).catch(() => null);
  if (!user) {
    throw unauthorizedError("Connectez-vous pour finaliser votre commande.");
  }

  await enforceRateLimit("checkout", req, user.id);

  const body = parseOrThrow(checkoutSchema, await req.json().catch(() => null));

  const requestedProvider = (body.provider || "").trim().toLowerCase();
  const providerCode = requestedProvider || getDefaultProviderCode() || "";
  const provider = providerCode ? getPaymentProvider(providerCode) : null;
  const pilot = providerCode==="sandbox"&&await internalSandboxRuntimeAllowed(user.id);
  if(req.headers.get("user-agent")?.includes("FortiaAndroid/")&&!pilot)return Response.json({success:false,error:"Seul le paiement de test autorisé est disponible dans cette version Android."},{status:403});
  if(process.env.NODE_ENV==="production"&&providerCode==="sandbox"&&!pilot)throw new AppError(403,"PILOT_ACCESS","Paiement de test réservé aux comptes internes autorisés.");

  // Détermine si la commande est payante AVANT de créer quoi que ce soit.
  const pricing = await resolveOrderItems(body.items);
  const needsPayment = pricing.subtotalMinor > 0;

  if (needsPayment && !provider) {
    throw new AppError(
      503,
      "NO_PROVIDER",
      "Aucun moyen de paiement n'est disponible sur le serveur."
    );
  }
  if (needsPayment && provider && !provider.isConfigured()) {
    throw new AppError(
      503,
      "PROVIDER_NOT_CONFIGURED",
      "Ce moyen de paiement n'est pas configuré sur le serveur."
    );
  }

  if(needsPayment&&provider){const mode=configuredProviderMode(provider.code);if(mode==="unclassified"||(mode==="live"&&!livePaymentsEnabled())||(mode==="sandbox"&&(process.env.PAYMENTS_LIVE_ENABLED==="true"||(process.env.NODE_ENV==="production"&&!pilot))))throw new AppError(503,"PAYMENT_MODE_NOT_AUTHORIZED","Mode réel non autorisé ou mode fournisseur non vérifié.");}

  const order = await createOrder({
    buyer: {
      userId: user.id,
      name: body.buyer?.name || user.name || "Client FORTIA",
      email: user.email,
      phone: body.buyer?.phone || user.phone || "",
    },
    items: body.items,
    internalSandbox:pilot&&needsPayment,
  });

  if (!order.requiresPayment) {
    return NextResponse.json({
      success: true,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      status: "paid",
      totalMinor: order.totalMinor,
      currency: order.currency,
      requiresRedirect: false,
      checkoutUrl: "",
    });
  }

  if(pilot){
    const paymentId=await confirmPilotCheckout(order.orderId,user.id);
    return NextResponse.json({success:true,orderId:order.orderId,orderNumber:order.orderNumber,status:"paid",totalMinor:order.totalMinor,currency:order.currency,provider:"sandbox",paymentId,requiresRedirect:false,checkoutUrl:"",sandbox:true,message:"Paiement de test confirmé. Aucun débit réel."});
  }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin)
    .split(",")[0]
    .trim()
    .replace(/\/$/, "");

  // Jeton signé : la page de retour doit fonctionner même si le client
  // revient d'un autre navigateur / WebView (cookie de session absent).
  const returnToken = createReturnToken(order.orderId);

  const payment = await startPayment({
    orderId: order.orderId,
    userId: user.id,
    providerCode,
    successUrl: `${appUrl}/payments/return?order_id=${order.orderId}&token=${encodeURIComponent(returnToken)}`,
    cancelUrl: `${appUrl}/payments/cancel?order_id=${order.orderId}`,
  });

  return NextResponse.json({
    success: true,
    orderId: order.orderId,
    orderNumber: order.orderNumber,
    status: "pending",
    totalMinor: order.totalMinor,
    currency: order.currency,
    provider: payment.provider,
    paymentId: payment.paymentId,
    requiresRedirect: !!payment.checkoutUrl,
    checkoutUrl: payment.checkoutUrl,
    returnToken,
    message: "Commande créée. Le paiement doit encore être confirmé par le fournisseur.",
  });
});

