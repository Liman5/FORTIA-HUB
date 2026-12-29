import { NextRequest, NextResponse, after } from "next/server";
import { forgotPasswordSchema } from "@/lib/validation";
import { parseOrThrow } from "@/lib/validation/common";
import { withApiRoute } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { sendResetLink } from "@/lib/server/passwordReset";

export const dynamic = "force-dynamic";

export const POST = withApiRoute(async (req: NextRequest) => {
  await enforceRateLimit("authPasswordReset", req);
  const { email } = parseOrThrow(forgotPasswordSchema, await req.json().catch(() => null));
  // Return before account lookup/delivery, so provider timings cannot enumerate accounts.
  // Await in isolated direct-route tests, where Next's request lifecycle is absent.
  const deliver = async () => {
    try { await sendResetLink(email); }
    catch { console.warn("[PASSWORD RESET] Demande non traitée."); }
  };
  if (process.env.NODE_ENV === "test") await deliver();
  else after(deliver);
  return NextResponse.json({
    success: true,
    message: "Si un compte existe pour cette adresse, vous recevrez un email de réinitialisation.",
  }, { headers: { "Cache-Control": "no-store" } });
});
