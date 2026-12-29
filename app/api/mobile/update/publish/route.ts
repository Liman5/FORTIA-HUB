import { NextRequest, NextResponse } from "next/server";
import { authorizeReleaseWorkflow, broadcastMobileRelease, getRecordedMobileRelease, recordMobileRelease, resolveGithubMobileRelease } from "@/lib/server/mobileUpdate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const identity = await authorizeReleaseWorkflow(request.headers.get("authorization"));
  if (!identity) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Only the signed workflow can select a release; the body can only represent pagination.
  const raw = await request.text().catch(() => "");
  if (raw.length > 500) return NextResponse.json({ error: "Invalid batch" }, { status: 400 });
  let body: { cursor?: string };
  try { body = raw ? JSON.parse(raw) : {}; } catch { return NextResponse.json({ error: "Invalid batch" }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some(k => k !== "cursor") ||
      (body.cursor !== undefined && (typeof body.cursor !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(body.cursor)))) {
    return NextResponse.json({ error: "Invalid batch" }, { status: 400 });
  }
  try {
    const latest = await getRecordedMobileRelease();
    // Cursor calls use only the exact, already-verified immutable release. New publications
    // independently verify release metadata and the actual artifact before updating the pointer.
    const release = body.cursor && latest?.tag === identity.tag && latest.commitSha === identity.commitSha
      ? latest : await resolveGithubMobileRelease(identity.tag, identity.commitSha);
    if (!(await recordMobileRelease(release))) return NextResponse.json({ success: true, superseded: true, sent: 0, failed: 0, skipped: 0, nextCursor: null });
    const result = await broadcastMobileRelease(release, body.cursor);
    return NextResponse.json({ success: true, ...result });
  } catch {
    // No tokens, account data, payloads or provider responses in logs.
    return NextResponse.json({ error: "Android release unavailable" }, { status: 503 });
  }
}
