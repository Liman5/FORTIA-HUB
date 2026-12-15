import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { touchPresence } from "@/lib/modules/messaging/messaging";

export const dynamic = "force-dynamic";

/**
 * POST /api/presence — battement de cœur de présence (« en ligne »).
 * L'identité vient uniquement du cookie de session : on ne peut pas
 * déclarer quelqu'un d'autre en ligne.
 */
export const POST = withApiRoute(async (req: NextRequest) => {
  const user = await getCurrentUser(req).catch(() => null);
  if (!user) throw unauthorizedError();
  await touchPresence(user.id);
  return NextResponse.json({ success: true, at: new Date().toISOString() });
});
