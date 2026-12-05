/**
 * Phase 5: Encrypted Hosting Provider Credentials (AES-256-GCM) & Secret Redaction.
 *
 * Security invariants:
 * - Provider tokens are never stored in plaintext or returned to the frontend.
 * - Ciphertext is bound to (userId, providerId, connectionId) via GCM AAD.
 * - Cross-user decryption is rejected before crypto verification.
 */

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { redactDevSecrets } from "../../dev-engine/vault";
import type {
  EncryptedProviderConnection,
  HostingProviderId,
  PublicProviderConnection,
} from "../types";
import { HostingSecurityError } from "./policy";

const ALGO = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_BYTES = 32;

function resolveHostingMasterKey(
  env: Record<string, string | undefined> = process.env,
  version = 1
): { key: Buffer; version: number } {
  const raw =
    (version === 2 ? env.HOSTING_VAULT_MASTER_KEY_V2 : undefined) ||
    env.HOSTING_VAULT_MASTER_KEY ||
    env.VAULT_MASTER_KEY_V1 ||
    env.VAULT_MASTER_KEY;

  if (!raw || !raw.trim()) {
    throw new HostingSecurityError(
      "CREDENTIAL_ERROR",
      "Hosting credential encryption key is not configured."
    );
  }

  const trimmed = raw.trim();
  const isHex = /^[0-9a-fA-F]{64}$/.test(trimmed);
  const buf = Buffer.from(trimmed, isHex ? "hex" : "base64");
  if (buf.length !== KEY_BYTES) {
    throw new HostingSecurityError(
      "CREDENTIAL_ERROR",
      "Hosting credential encryption key must be 32 bytes."
    );
  }
  return { key: buf, version };
}

function buildProviderAad(
  userId: string,
  providerId: Exclude<HostingProviderId, "byoai">,
  connectionId: string
): Buffer {
  const u = userId.trim();
  const c = connectionId.trim();
  if (!u || !c || u.includes(":") || c.includes(":")) {
    throw new HostingSecurityError(
      "CREDENTIAL_ERROR",
      "Invalid credential AAD segment."
    );
  }
  return Buffer.from(`hosting:${u}:${providerId}:${c}`, "utf8");
}

function maskTokenHint(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length <= 8) return "****";
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export function encryptProviderCredential(opts: {
  userId: string;
  providerId: Exclude<HostingProviderId, "byoai">;
  label: string;
  plaintextToken: string;
  isMock?: boolean;
  env?: Record<string, string | undefined>;
  now?: number;
}): EncryptedProviderConnection {
  const userId = opts.userId.trim();
  const token = opts.plaintextToken.trim();
  if (!userId || !token || token.length < 8) {
    throw new HostingSecurityError(
      "CREDENTIAL_ERROR",
      "Valid userId and provider token (min 8 chars) are required."
    );
  }

  const id = randomUUID();
  const { key, version } = resolveHostingMasterKey(opts.env, 1);
  const iv = randomBytes(IV_BYTES);
  const aad = buildProviderAad(userId, opts.providerId, id);

  const cipher = createCipheriv(ALGO, key, iv);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  const now = opts.now ?? Date.now();

  return {
    id,
    userId,
    providerId: opts.providerId,
    label: opts.label.trim().slice(0, 48) || `${opts.providerId} account`,
    encryptedToken: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    keyVersion: version,
    tokenHint: maskTokenHint(token),
    status: "connected",
    isMock: opts.isMock ?? true,
    createdAt: now,
    updatedAt: now,
  };
}

export function decryptProviderCredential(
  record: EncryptedProviderConnection,
  requestingUserId: string,
  env: Record<string, string | undefined> = process.env
): string {
  if (record.userId !== requestingUserId.trim()) {
    throw new HostingSecurityError(
      "FORBIDDEN",
      "Forbidden: cross-user provider credential access denied."
    );
  }
  if (record.status !== "connected") {
    throw new HostingSecurityError(
      "CREDENTIAL_ERROR",
      `Provider connection is ${record.status}.`
    );
  }

  const { key } = resolveHostingMasterKey(env, record.keyVersion);
  const aad = buildProviderAad(record.userId, record.providerId, record.id);
  const decipher = createDecipheriv(
    ALGO,
    key,
    Buffer.from(record.iv, "base64")
  );
  decipher.setAAD(aad);
  decipher.setAuthTag(Buffer.from(record.authTag, "base64"));

  try {
    const plain = Buffer.concat([
      decipher.update(Buffer.from(record.encryptedToken, "base64")),
      decipher.final(),
    ]);
    return plain.toString("utf8");
  } catch {
    throw new HostingSecurityError(
      "CREDENTIAL_ERROR",
      "Failed to decrypt provider credential."
    );
  }
}

export function toPublicProviderConnection(
  record: EncryptedProviderConnection
): PublicProviderConnection {
  const { encryptedToken: _e, iv: _i, authTag: _a, ...pub } = record;
  return pub;
}

export function redactHostingSecrets(
  text: string,
  extraSecrets: string[] = []
): string {
  let out = redactDevSecrets(text, extraSecrets);
  // Redact common Vercel / Cloudflare / Bearer tokens
  out = out.replace(/\bBearer\s+[A-Za-z0-9._-]{12,}\b/gi, "Bearer [REDACTED]");
  out = out.replace(/\bvrc_[A-Za-z0-9_-]{12,}\b/g, "vrc_[REDACTED]");
  out = out.replace(/\bcf_[A-Za-z0-9_-]{12,}\b/g, "cf_[REDACTED]");
  return out;
}
