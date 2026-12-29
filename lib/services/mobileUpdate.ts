/** Android test-APK update manifest validation. No authorization decision is based on UA. */
export const nativeUpdateEvent = "fortia:native-update-check";
export type MobileRelease = {
  versionName: string;
  versionCode: number;
  minimumVersionCode: number;
  releaseNotes: string;
  downloadUrl: string;
  sha256: string;
  store: "github";
  mandatory: boolean;
};

function code(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 2_100_000_000;
}
export function readInstalledBuild(info: unknown): number | null {
  if (!info || typeof info !== "object") return null;
  const value = info as { id?: unknown; build?: unknown };
  if (value.id !== "com.fortiahub.app" || typeof value.build !== "string" || !/^[1-9]\d{0,9}$/.test(value.build)) return null;
  const installed = Number(value.build);
  return code(installed) ? installed : null;
}

/** Exact release asset on our repository; no arbitrary URI, redirects or query parameters supplied by API. */
export function validTestApkUrl(value: unknown, version: string): value is string {
  if (typeof value !== "string" || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version)) return false;
  const base = "https://github.com/Liman5/FORTIA-HUB/releases/download/v" + version + "-test.";
  const suffix = "/FORTIA-HUB-test-" + version + ".apk";
  if (!value.startsWith(base) || !value.endsWith(suffix)) return false;
  return /^[1-9]\d{0,7}$/.test(value.slice(base.length, -suffix.length));
}

export function validateMobileRelease(input: unknown, installed: number): MobileRelease | null {
  if (!code(installed) || !input || typeof input !== "object") return null;
  const value = input as Partial<MobileRelease> & { available?: unknown };
  if (value.available !== true || value.store !== "github" || !code(value.versionCode) ||
      !code(value.minimumVersionCode) || value.versionCode <= installed ||
      value.minimumVersionCode > value.versionCode || typeof value.versionName !== "string" ||
      !validTestApkUrl(value.downloadUrl, value.versionName) ||
      typeof value.sha256 !== "string" || !/^[a-fA-F0-9]{64}$/.test(value.sha256) ||
      typeof value.releaseNotes !== "string") return null;
  return {
    versionName: value.versionName, versionCode: value.versionCode,
    minimumVersionCode: value.minimumVersionCode, releaseNotes: value.releaseNotes.slice(0, 1800).trim(),
    downloadUrl: value.downloadUrl, sha256: value.sha256.toLowerCase(),
    store: "github", mandatory: installed < value.minimumVersionCode
  };
}

export function isMobileUpdateNotice(value?: { url?: string; kind?: string; tag?: string }): boolean {
  if (!value) return false;
  if (value.kind === "mobile-update" || (typeof value.tag === "string" && /^fortia-mobile-update-\d+$/.test(value.tag))) return true;
  if (!value.url) return false;
  try {
    const url = new URL(value.url, "https://www.fortiahub.com");
    return url.origin === "https://www.fortiahub.com" && url.pathname === "/" &&
      url.search === "?fortia-update=1" && !url.hash;
  } catch { return false; }
}
