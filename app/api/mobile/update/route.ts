import { NextRequest, NextResponse } from "next/server";
import { getRecordedMobileRelease, isMobileAssetReachable, isNativeAndroidUA, nativeBuildCode, validVersionCode } from "@/lib/server/mobileUpdate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Vary: "User-Agent" };
const unavailable = () => NextResponse.json({ available: false }, { headers });

export async function GET(request: NextRequest) {
  const ua = request.headers.get("user-agent") || "";
  const raw = request.nextUrl.searchParams.get("versionCode");
  if (!isNativeAndroidUA(ua) || !raw || !/^[1-9]\d{0,9}$/.test(raw)) return unavailable();
  const installed = Number(raw);
  const nativeCode = nativeBuildCode(ua);
  if (!validVersionCode(installed) || (nativeCode !== null && nativeCode !== installed)) return unavailable();
  try {
    const release = await getRecordedMobileRelease();
    if (!release || installed >= release.versionCode || !(await isMobileAssetReachable(release))) return unavailable();
    const { versionName, versionCode, minimumVersionCode, releaseNotes, downloadUrl, sha256, store } = release;
    return NextResponse.json({ available: true, versionName, versionCode, minimumVersionCode, releaseNotes, downloadUrl, sha256, store }, { headers });
  } catch { return unavailable(); }
}
