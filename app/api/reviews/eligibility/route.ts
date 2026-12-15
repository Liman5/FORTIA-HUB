import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { withApiRoute } from "@/lib/server/errors";
import {
  getReviewEligibility,
  normalizeTargetType,
  requireUuid,
} from "@/lib/modules/reviews/reviews";

export const dynamic = "force-dynamic";

/**
 * GET /api/reviews/eligibility?type=course|product&targetId=…
 * Le membre peut-il noter ce contenu ? (achat réel vérifié côté serveur)
 */
export const GET = withApiRoute(async (req: NextRequest) => {
  const user = await getCurrentUser(req).catch(() => null);
  const search = req.nextUrl.searchParams;
  const type = normalizeTargetType(search.get("type"));
  const targetId = requireUuid(search.get("targetId"), "Contenu invalide.");

  const eligibility = await getReviewEligibility(
    user ? { id: user.id, email: user.email, name: user.name || "" } : null,
    type,
    targetId
  );
  return NextResponse.json({ success: true, data: eligibility });
});
