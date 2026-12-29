import { NextRequest, NextResponse } from "next/server";
import { resetPasswordSchema } from "@/lib/validation";
import { parseOrThrow } from "@/lib/validation/common";
import { withApiRoute } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { consumeResetLink } from "@/lib/server/passwordReset";
import { clearSessionCookie } from "@/lib/services/authSession";

export const dynamic = "force-dynamic";

export const POST = withApiRoute(async (req: NextRequest) => {
  await enforceRateLimit("authPasswordReset", req);
  const body = parseOrThrow(resetPasswordSchema, await req.json().catch(() => null));
  await consumeResetLink(body.accessToken, body.password);
  const response = NextResponse.json({
    success: true,
    message: "Votre mot de passe a été réinitialisé. Vous pouvez vous reconnecter.",
  }, { headers: { "Cache-Control": "no-store" } });
  clearSessionCookie(response);
  return response;
});
