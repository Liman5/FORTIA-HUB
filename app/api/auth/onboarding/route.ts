import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/services/authSession";
import { forbiddenError, unauthorizedError, validationError, withApiRoute } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { parseOrThrow } from "@/lib/validation/common";
import { onboardingIntents, onboardingSources, onboardingKey } from "@/lib/data/registrationOnboarding";

const schema = z.object({
  intent: z.enum(onboardingIntents).optional(),
  source: z.enum(onboardingSources).optional(),
}).strict().refine(value => value.intent !== undefined || value.source !== undefined, {
  message: "Au moins une réponse est nécessaire.",
});

export const POST = withApiRoute(async (req) => {
  const user = await getCurrentUser(req);
  if (!user) throw unauthorizedError();
  if (user.accountType !== "buyer") throw forbiddenError();
  if (req.headers.get("x-fortia-onboarding") !== "1" ||
      req.headers.get("sec-fetch-site") === "cross-site" ||
      !req.headers.get("content-type")?.startsWith("application/json") ||
      Number(req.headers.get("content-length")) > 512) {
    throw validationError([{ path: "body", message: "Requête incohérente." }]);
  }
  await enforceRateLimit("publicForm", req, user.id);
  const raw = await req.text();
  if (raw.length > 512) throw validationError([{ path: "body", message: "Requête trop longue." }]);
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { payload = null; }
  const answers = parseOrThrow(schema, payload);

  // Session-owned optional preferences, never account, KYC or seller status.
  // Recheck and serialize against the account's status before writing.
  const key = onboardingKey(user.id);
  await prisma.$transaction(async tx => {
    const active = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM users
      WHERE id = ${user.id} AND is_active = true
        AND account_status = 'active' AND account_type = 'buyer'
      FOR UPDATE
    `;
    if (!active.length) throw forbiddenError();
    await tx.platformConfig.upsert({
      where: { key },
      create: { key, value: answers },
      update: { value: answers },
    });
  });

  return Response.json({ success: true }, { headers: { "Cache-Control": "private, no-store" } });
});
