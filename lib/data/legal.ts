export interface LegalBundle {
  version: string;
  publishedAt: string | null;
  terms: string;
  privacy: string;
  internalTest: boolean;
}
export interface LegalDraft {
  revision: string;
  terms: string;
  privacy: string;
  updatedAt: string | null;
}
export const LEGAL_TERMS_URL = "/conditions-utilisation";
export const LEGAL_PRIVACY_URL = "/politique-confidentialite";
export const LEGAL_MAX_LENGTH = 50000;
export const legalAcceptanceKey = (userId: string) => `private:legal-acceptance:${userId}`;
export const LEGAL_VERSION_PREFIX = "private:legal:version:";
export const LEGAL_CURRENT_KEY = "private:legal:current";
export const LEGAL_DRAFT_KEY = "private:legal:draft";
export function isLegalVersion(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9-]{1,100}$/.test(value);
}
export function isLegalText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= LEGAL_MAX_LENGTH && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value);
}
export function decodeLegalBundle(value: unknown): LegalBundle {
  if (!value || typeof value !== "object") throw new Error("Invalid legal bundle");
  const v = value as Partial<LegalBundle>;
  if (!isLegalVersion(v.version) || !isLegalText(v.terms) || !isLegalText(v.privacy) || typeof v.internalTest !== "boolean" || !(v.publishedAt === null || (typeof v.publishedAt === "string" && Number.isFinite(Date.parse(v.publishedAt))))) {
    throw new Error("Invalid legal bundle");
  }
  return {version:v.version, terms:v.terms, privacy:v.privacy, internalTest:v.internalTest, publishedAt:v.publishedAt};
}
export function decodeLegalDraft(value: unknown): LegalDraft {
  if (!value || typeof value !== "object") throw new Error("Invalid legal draft");
  const v = value as Partial<LegalDraft>;
  if (typeof v.revision !== "string" || !isLegalText(v.terms) || !isLegalText(v.privacy) || !(v.updatedAt === null || (typeof v.updatedAt === "string" && Number.isFinite(Date.parse(v.updatedAt))))) throw new Error("Invalid legal draft");
  return {revision:v.revision, terms:v.terms, privacy:v.privacy, updatedAt:v.updatedAt};
}
