import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/services/authSession";
import { unauthorizedError, withApiRoute } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import {
  listReviews,
  normalizeTargetType,
  requireUuid,
  upsertReview,
} from "@/lib/modules/reviews/reviews";
import type { ReviewFilter, ReviewSort } from "@/lib/modules/reviews/rules";

export const dynamic = "force-dynamic";

function parseFilter(value: string | null): ReviewFilter {
  return value === "positive" || value === "mixed" || value === "negative" ? value : "all";
}

function parseSort(value: string | null): ReviewSort {
  return value === "highest" || value === "lowest" ? value : "recent";
}

/**
 * GET /api/reviews?type=course|product&targetId=…&filter=all|positive|mixed|negative
 *                    &stars=1..5&sort=recent|highest|lowest&limit=10&offset=0
 * Liste PUBLIQUE paginée + statistiques réelles (aucune donnée personnelle).
 */
export const GET = withApiRoute(async (req: NextRequest) => {
  const user = await getCurrentUser(req).catch(() => null);
  const search = req.nextUrl.searchParams;
  const type = normalizeTargetType(search.get("type"));
  const targetId = requireUuid(search.get("targetId"), "Contenu invalide.");

  const starsRaw = Number(search.get("stars") || 0);
  const result = await listReviews({
    type,
    targetId,
    filter: parseFilter(search.get("filter")),
    stars: starsRaw >= 1 && starsRaw <= 5 ? Math.round(starsRaw) : null,
    sort: parseSort(search.get("sort")),
    limit: Number(search.get("limit") || 10),
    offset: Number(search.get("offset") || 0),
    actorId: user?.id || null,
  });
  return NextResponse.json({ success: true, data: result });
});

/**
 * POST /api/reviews { type, targetId, rating, comment }
 * Publie ou met à jour SON avis (acheteur vérifié uniquement, jamais le
 * propriétaire du contenu, un seul avis actif par contenu).
 */
export const POST = withApiRoute(async (req: NextRequest) => {
  const user = await getCurrentUser(req).catch(() => null);
  if (!user) throw unauthorizedError();
  await enforceRateLimit("reviewWrite", req, user.id);

  const body = await req.json().catch(() => null);
  const type = normalizeTargetType(body?.type);
  const result = await upsertReview(
    { id: user.id, email: user.email, name: user.name || "" },
    type,
    body?.targetId,
    body?.rating,
    body?.comment
  );
  return NextResponse.json({ success: true, data: result });
});
