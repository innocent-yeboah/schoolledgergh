import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { PORTAL_TOKEN_PATTERN } from "@/lib/portal/paths";

export { INVALID_PORTAL_LINK, PORTAL_TOKEN_PATTERN, isPortalToken, portalPath, portalReceiptPath, receiptNumber } from "@/lib/portal/paths";

export const PORTAL_TOKEN_BYTES = 32;
export const PORTAL_HASH_PATTERN = /^[a-f0-9]{64}$/;
export const PORTAL_LINK_TTL_DAYS = 180;
export const PORTAL_PAY_REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const PORTAL_PAY_REF_LENGTH = 10;

export function createPortalToken(bytes: Buffer = randomBytes(PORTAL_TOKEN_BYTES)): string {
  if (bytes.length !== PORTAL_TOKEN_BYTES) {
    throw new Error("A portal token must be 32 random bytes.");
  }
  return bytes.toString("base64url");
}

export function hashPortalToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function hashesMatch(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function createPortalPayRef(): string {
  let out = "";
  for (let i = 0; i < PORTAL_PAY_REF_LENGTH; i += 1) {
    out += PORTAL_PAY_REF_ALPHABET[randomInt(PORTAL_PAY_REF_ALPHABET.length)];
  }
  return `SLP-${out}`;
}

export function dummyPortalHash(): string {
  return hashPortalToken("invalid-portal-token-placeholder-value-000");
}

export function assertPortalTokenShape(token: string): boolean {
  return PORTAL_TOKEN_PATTERN.test(token);
}
