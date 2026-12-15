import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { listManageableReviews, normalizeTargetType } from "@/lib/modules/reviews/reviews";

export const dynamic = "force-dynamic";

/**
 * GET /api/reviews/manage?type=course|product&targetId=…
 * Avis reçus par le formateur (ses formations) ou le vendeur (ses produits).
 */
export const GET = withApiRoute(async (req: NextRequest) => {
  const user = await getCurrentUser(req).catch(() => null);
  if (!user) throw unauthorizedError();

  const search = req.nextUrl.searchParams;
  const type = normalizeTargetType(search.get("type"));
  const result = await listManageableReviews(
    { id: user.id, email: user.email, name: user.name || "" },
    type,
    search.get("targetId")
  );
  return NextResponse.json({ success: true, data: result });
});
