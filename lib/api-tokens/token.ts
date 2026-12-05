/**
 * Cryptographic API Token Generation, SHA-256 Hashing & Redaction.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const API_TOKEN_PREFIX = "byo_";

export function generateApiToken(): {
  plaintextToken: string;
  tokenHash: string;
  tokenHint: string;
} {
  const randomPart = randomBytes(32).toString("base64url");
  const plaintextToken = `${API_TOKEN_PREFIX}${randomPart}`;
  const tokenHash = hashApiToken(plaintextToken);
  const tokenHint = buildTokenHint(plaintextToken);
  return { plaintextToken, tokenHash, tokenHint };
}

export function hashApiToken(plaintextToken: string): string {
  return createHash("sha256").update(plaintextToken, "utf8").digest("hex");
}

export function buildTokenHint(plaintextToken: string): string {
  const trimmed = plaintextToken.trim();
  if (trimmed.length <= 12) return "byo_****";
  return `${trimmed.slice(0, 8)}...${trimmed.slice(-4)}`;
}

export function isValidApiTokenFormat(raw: string): boolean {
  const trimmed = (raw || "").trim();
  return (
    trimmed.startsWith(API_TOKEN_PREFIX) &&
    trimmed.length >= 24 &&
    trimmed.length <= 128 &&
    /^byo_[A-Za-z0-9_-]+$/.test(trimmed)
  );
}

export function verifyApiTokenHash(
  plaintextToken: string,
  expectedHashHex: string
): boolean {
  if (!isValidApiTokenFormat(plaintextToken)) return false;
  if (!/^[0-9a-f]{64}$/i.test(expectedHashHex)) return false;
  const actual = Buffer.from(hashApiToken(plaintextToken), "hex");
  const expected = Buffer.from(expectedHashHex, "hex");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function redactApiTokens(text: string): string {
  return (text || "").replace(/\bbyo_[A-Za-z0-9_-]{12,}\b/g, "byo_[REDACTED]");
}
