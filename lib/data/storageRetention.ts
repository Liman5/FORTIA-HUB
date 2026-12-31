// These files may be referenced by entitlements, old course versions, or
// historical records. Generic deletion needs an authoritative reference audit.
const RETAINED = new Set([
  "course-media", "course-previews", "course-preview-staging",
  "studio-staging", "product-files", "kyc-documents", "certificates", "support-evidence",
]);
export const requiresRetentionAudit = (folder: string) => RETAINED.has(folder);