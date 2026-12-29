import "server-only";
import { createHash } from "node:crypto";
import { createRemoteJWKSet, customFetch, jwtVerify } from "jose";
import { prisma } from "@/lib/prisma";
import { createMobileUpdateSender } from "@/lib/services/fcmPush";

export const MOBILE_UPDATE_PREFIX = "private:mobile-update:";
const latestKey = MOBILE_UPDATE_PREFIX + "latest";
const repo = "Liman5/FORTIA-HUB";
const api = "https://api.github.com/repos/" + repo;
const audience = "https://www.fortiahub.com/api/mobile/update/publish";
const issuer = "https://token.actions.githubusercontent.com";
const workflowPath = repo + "/.github/workflows/fortia-android-update.yml@";
const tagPattern = /^v((?:0|[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3}))-test\.[1-9]\d{0,3}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const shaPattern = /^[a-f0-9]{40}$/;
const repoId = "1323104165";
const ownerId = "220628121";
const githubHeaders = { Accept: "application/vnd.github+json", "User-Agent": "Fortia-Android-Updates", "X-GitHub-Api-Version": "2022-11-28" };

export type MobileRelease = {
  releaseId: number;
  assetId: number;
  tag: string;
  commitSha: string;
  versionName: string;
  versionCode: number;
  minimumVersionCode: number;
  releaseNotes: string;
  downloadUrl: string;
  sha256: string;
  size: number;
  store: "github";
};

export function isNativeAndroidUA(ua: string) {
  return ua.length <= 2048 && /(?:^|\s)FortiaAndroid\/1(?:\s|$)/.test(ua);
}
export function validVersionCode(x: unknown): x is number {
  return Number.isInteger(x) && Number(x) > 0 && Number(x) <= 2100000000;
}
export function nativeBuildCode(ua: string): number | null {
  const m = /(?:^|\s)FortiaBuild\/([1-9]\d{0,9})(?:\s|$)/.exec(ua);
  const n = m ? Number(m[1]) : 0;
  return validVersionCode(n) ? n : null;
}
/** Keep the app markers before 300-byte logging/storage truncation; UA is identification, not authorization. */
export function storedFcmUserAgent(ua: string, platform: string, reportedCode?: unknown) {
  if (platform !== "android" || !isNativeAndroidUA(ua)) return ua.slice(0, 300);
  const code = nativeBuildCode(ua) ?? (validVersionCode(reportedCode) ? reportedCode : null);
  return ("FortiaAndroid/1" + (code ? " FortiaBuild/" + code : "") + " " + ua).slice(0, 300);
}

const keys = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks"), {
  timeoutDuration: 5000,
  cooldownDuration: 30000,
  [customFetch]: (url, options) => fetch(url, { ...options, redirect: "error" }),
});

/** No shared secret or workflow-controlled URL; verify GitHub's signed identity. */
export async function authorizeReleaseWorkflow(authorization: string | null) {
  const match = /^Bearer ([A-Za-z0-9_.-]{80,12000})$/.exec(authorization || "");
  if (!match) return null;
  try {
    const { payload: p } = await jwtVerify(match[1], keys, {
      algorithms: ["RS256"], issuer, audience, maxTokenAge: "10m", clockTolerance: 5,
    });
    if (p.repository !== repo || p.repository_id !== repoId || p.repository_owner_id !== ownerId ||
      p.event_name !== "release" || p.ref_type !== "tag" || typeof p.ref !== "string" ||
      typeof p.sha !== "string" || !shaPattern.test(p.sha) ||
      p.aud !== audience || typeof p.iat !== "number" || typeof p.exp !== "number" ||
      p.exp <= p.iat || p.exp - p.iat > 600 || typeof p.jti !== "string") return null;
    const tag = p.ref.startsWith("refs/tags/") ? p.ref.slice(10) : "";
    if (!tagPattern.test(tag) || p.workflow_ref !== workflowPath + p.ref) return null;
    return { tag, commitSha: p.sha };
  } catch {
    return null;
  }
}
function canonicalDownload(tag: string, versionName: string) {
  return "https://github.com/" + repo + "/releases/download/" + tag + "/FORTIA-HUB-test-" + versionName + ".apk";
}
function isIntegerId(x: unknown): x is number {
  return Number.isSafeInteger(x) && Number(x) > 0;
}
function isRelease(value: unknown): value is MobileRelease {
  if (!value || typeof value !== "object") return false;
  const m = value as MobileRelease;
  const match = tagPattern.exec(m.tag || "");
  return !!match && match[1] === m.versionName && shaPattern.test(m.commitSha || "") &&
    isIntegerId(m.releaseId) && isIntegerId(m.assetId) && validVersionCode(m.versionCode) &&
    m.minimumVersionCode === m.versionCode && typeof m.releaseNotes === "string" && m.releaseNotes.length <= 1500 &&
    digestPattern.test(m.sha256 || "") && m.downloadUrl === canonicalDownload(m.tag, m.versionName) &&
    Number.isSafeInteger(m.size) && m.size >= 1000000 && m.size <= 250000000 && m.store === "github";
}
export async function getRecordedMobileRelease(): Promise<MobileRelease | null> {
  const row = await prisma.platformConfig.findUnique({ where: { key: latestKey }, select: { value: true } });
  return isRelease(row?.value) ? row.value : null;
}

async function githubJson(path: string) {
  const response = await fetch(api + path, { headers: githubHeaders, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("Github release unavailable");
  return response.json();
}
type Asset = { id?: unknown; name?: unknown; state?: unknown; size?: unknown; digest?: unknown; browser_download_url?: unknown };
/** Re-fetch release, tag commit and checked-in Gradle version. Only the exact uploaded APK with a SHA-256 digest is eligible. */
export async function resolveGithubMobileRelease(tag: string, commitSha: string): Promise<MobileRelease> {
  const match = tagPattern.exec(tag);
  if (!match || !shaPattern.test(commitSha)) throw new Error("Invalid tag");
  const versionName = match[1];
  const [release, commit, gradle] = await Promise.all([
    githubJson("/releases/tags/" + encodeURIComponent(tag)),
    githubJson("/commits/" + encodeURIComponent(tag)),
    githubJson("/contents/mobile/android/app/build.gradle?ref=" + commitSha),
  ]);
  if (commit.sha !== commitSha || release.tag_name !== tag || release.draft !== false || release.prerelease !== true ||
    !isIntegerId(release.id) || typeof release.published_at !== "string" || !Array.isArray(release.assets)) throw new Error("Invalid release metadata");
  if (gradle.encoding !== "base64" || typeof gradle.content !== "string" || gradle.content.length > 200000) throw new Error("Invalid Gradle metadata");
  const codeText = Buffer.from(gradle.content, "base64").toString("utf8");
  const codes = [...codeText.matchAll(/^\s*versionCode\s+([1-9]\d{0,9})\s*$/gm)];
  const names = [...codeText.matchAll(/^\s*versionName\s+"([^"]+)"\s*$/gm)];
  const versionCode = Number(codes[0]?.[1]);
  if (codes.length !== 1 || names.length !== 1 || names[0][1] !== versionName || !validVersionCode(versionCode) ||
    !/applicationId\s+"com\.fortiahub\.app"/.test(codeText)) throw new Error("Version does not match Android build");
  const assets: Asset[] = release.assets.filter((a: Asset) => a.name === "FORTIA-HUB-test-" + versionName + ".apk");
  const asset = assets[0];
  const url = canonicalDownload(tag, versionName);
  if (assets.length !== 1 || asset.state !== "uploaded" || asset.browser_download_url !== url ||
      typeof asset.digest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(asset.digest) ||
      !isIntegerId(asset.id) || !isIntegerId(asset.size)) throw new Error("Invalid Android artifact");
  const resolved: MobileRelease = {
    releaseId: release.id, assetId: asset.id, tag, commitSha, versionName, versionCode, minimumVersionCode: versionCode,
    releaseNotes: "Installez la nouvelle version de Fortia Hub pour bénéficier des dernières améliorations.",
    downloadUrl: url, sha256: asset.digest.slice(7), size: asset.size, store: "github",
  };
  if (!isRelease(resolved) || !(await isMobileAssetReachable(resolved, true))) throw new Error("Artifact unavailable");
  return resolved;
}

const reachableCache = new Map<string, { expires: number; reachable: boolean }>();
/** HEAD follows only GitHub-owned release storage redirects. Any outage or replaced/missing asset blocks the popup. */
export async function isMobileAssetReachable(release: MobileRelease, force = false): Promise<boolean> {
  if (!isRelease(release)) return false;
  const cached = reachableCache.get(release.sha256);
  if (!force && cached && cached.expires > Date.now()) return cached.reachable;
  let ok = false;
  try {
    // Verify digest still matches official metadata, not merely that a file at the same name exists.
    // Cache keeps public GitHub API requests bounded within warm server instances.
    const data = await githubJson("/releases/assets/" + release.assetId);
    if (data?.id !== release.assetId || data.state !== "uploaded" || data.browser_download_url !== release.downloadUrl ||
        data.digest !== "sha256:" + release.sha256 || data.size !== release.size) throw new Error("Asset changed");
    let url = new URL(release.downloadUrl);
    for (let i = 0; i < 4; i++) {
      if (url.protocol !== "https:" || url.username || url.password || url.port ||
          !["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"].includes(url.hostname)) break;
      const r = await fetch(url, { method: "HEAD", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(6000) });
      if (r.status === 200) {
        ok = Number(r.headers.get("content-length")) === release.size;
        break;
      }
      const next = r.headers.get("location");
      if (![301, 302, 303, 307, 308].includes(r.status) || !next) break;
      url = new URL(next, url);
    }
  } catch { /* fail open to the app */ }
  if (reachableCache.size > 16) reachableCache.clear();
  reachableCache.set(release.sha256, { reachable: ok, expires: Date.now() + (ok ? 90000 : 15000) });
  return ok;
}

/** Compare-and-swap, avoiding any schema migration. Never roll a recorded version back on replay or out-of-order delivery. */
export async function recordMobileRelease(release: MobileRelease) {
  if (!isRelease(release)) throw new Error("Invalid manifest");
  const versionKey = MOBILE_UPDATE_PREFIX + "version:" + release.versionCode;
  await prisma.platformConfig.createMany({ data: [{ key: versionKey, value: release, description: "Validated Android release" }], skipDuplicates: true });
  const immutable = await prisma.platformConfig.findUnique({ where: { key: versionKey }, select: { value: true } });
  if (!isRelease(immutable?.value) || immutable.value.tag !== release.tag || immutable.value.commitSha !== release.commitSha ||
      immutable.value.sha256 !== release.sha256 || immutable.value.assetId !== release.assetId || immutable.value.releaseId !== release.releaseId) {
    // The same build number cannot point to a different artifact; publish a new versionCode instead.
    return false;
  }
  await prisma.platformConfig.createMany({ data: [{ key: latestKey, value: release, description: "Latest validated Android release" }], skipDuplicates: true });
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await prisma.platformConfig.findUnique({ where: { key: latestKey }, select: { value: true } });
    if (!isRelease(row?.value)) throw new Error("Invalid latest manifest");
    if (row.value.versionCode > release.versionCode) return false;
    if (row.value.versionCode === release.versionCode) return row.value.sha256 === release.sha256 && row.value.commitSha === release.commitSha;
    const updated = await prisma.platformConfig.updateMany({
      where: { key: latestKey, value: { equals: row.value } },
      data: { value: release },
    });
    if (updated.count === 1) return true;
  }
  throw new Error("Concurrent release publication");
}

const targetWhere = { platform: "android", userAgent: { contains: "FortiaAndroid/1" }, user: { accountStatus: "active", isActive: true, isDemo: false } } as const;
const batchSize = 40;
export async function broadcastMobileRelease(release: MobileRelease, cursor?: string) {
  const latest = await getRecordedMobileRelease();
  if (!latest || latest.versionCode !== release.versionCode || latest.sha256 !== release.sha256) return { sent: 0, skipped: 0, failed: 0, nextCursor: null };
  const rows = await prisma.fcmToken.findMany({
    where: { ...targetWhere, ...(cursor ? { id: { gt: cursor } } : {}) },
    select: { id: true, token: true, userAgent: true }, orderBy: { id: "asc" }, take: batchSize + 1,
  });
  let sent = 0, skipped = 0, failed = 0;
  const batch = rows.slice(0, batchSize);
  const eligible = batch.filter(row => isNativeAndroidUA(row.userAgent) && (nativeBuildCode(row.userAgent) ?? 0) < release.versionCode);
  skipped += batch.length - eligible.length;
  if (eligible.length === 0) return { sent, skipped, failed, nextCursor: rows.length > batchSize ? batch[batch.length - 1].id : null };
  const send = await createMobileUpdateSender(release.versionCode);
  if (!send) throw new Error("FCM unavailable");
  // At-most-once per APK version/device. If a provider request has an ambiguous result,
  // keep the claim and rely on the mandatory app checker; no blind retries or duplicate pushes.
  for (let start = 0; start < eligible.length; start += 8) {
    // Stop sending an older version if a newer release superseded it during a longer batch.
    const current = await getRecordedMobileRelease();
    if (!current || current.versionCode !== release.versionCode || current.sha256 !== release.sha256) break;
    await Promise.all(eligible.slice(start, start + 8).map(async row => {
      const currentDevice = await prisma.fcmToken.findFirst({ where: { id: row.id, token: row.token, ...targetWhere }, select: { userAgent: true } });
      if (!currentDevice || !isNativeAndroidUA(currentDevice.userAgent) || (nativeBuildCode(currentDevice.userAgent) ?? 0) >= release.versionCode) { skipped++; return; }
      const key = MOBILE_UPDATE_PREFIX + "push:" + release.versionCode + ":" + createHash("sha256").update(row.token).digest("hex");
      const claim = await prisma.platformConfig.createMany({ data: [{ key, value: { releaseId: release.releaseId, state: "claimed" }, description: "Android update push claim" }], skipDuplicates: true });
      if (!claim.count) { skipped++; return; }
      let delivered = false;
      try { delivered = await send(row); } catch { /* unknown delivery; never resend blindly */ }
      if (delivered) sent++; else failed++;
      await prisma.platformConfig.updateMany({ where: { key }, data: { value: { releaseId: release.releaseId, state: delivered ? "sent" : "attempted" } } }).catch(() => {});
    }));
  }
  return { sent, skipped, failed, nextCursor: rows.length > batchSize ? batch[batch.length - 1].id : null };
}
