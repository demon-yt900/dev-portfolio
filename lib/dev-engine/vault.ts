/**
 * AES-256-GCM Envelope Credential Vault for DEV AI Development Engine.
 *
 * Security invariants:
 * - Keys are never persisted in plaintext or returned to the browser.
 * - Every ciphertext is bound to (userId, provider, keyId) via GCM AAD.
 * - Supports zero-downtime master key rotation (VAULT_MASTER_KEY_V1 -> V2).
 * - Cross-user decryption is strictly rejected before crypto verification.
 */

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { redactSecrets } from "../gemini";

export type DevProviderId = "openai" | "gemini" | "anthropic" | "deepseek";

export type EncryptedVaultRecord = {
  userId: string;
  provider: DevProviderId;
  keyId: string;
  encryptedKey: string; // base64
  iv: string; // base64 (12 bytes)
  authTag: string; // base64 (16 bytes)
  keyVersion: number;
  keyHint: string;
};

export type VaultEnv = Record<string, string | undefined>;

const ALGO = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_BYTES = 32;

function assertSafeSegment(name: string, value: string): string {
  const trimmed = (value || "").trim();
  if (!trimmed || trimmed.includes(":")) {
    throw new Error(`Invalid vault AAD segment for ${name}.`);
  }
  return trimmed;
}

/**
 * Builds deterministic GCM Additional Authenticated Data binding the ciphertext
 * to a specific user, provider, and key record ID.
 */
export function buildVaultAad(
  userId: string,
  provider: DevProviderId,
  keyId: string
): Buffer {
  const u = assertSafeSegment("userId", userId);
  const p = assertSafeSegment("provider", provider);
  const k = assertSafeSegment("keyId", keyId);
  return Buffer.from(`${u}:${p}:${k}`, "utf8");
}

function parseMasterKey(raw: string, version: number): Buffer {
  const trimmed = raw.trim();
  const isHex = /^[0-9a-fA-F]{64}$/.test(trimmed);
  const buf = Buffer.from(trimmed, isHex ? "hex" : "base64");
  if (buf.length !== KEY_BYTES) {
    throw new Error(
      `VAULT_MASTER_KEY_V${version} must decode to exactly 32 bytes (256 bits).`
    );
  }
  return buf;
}

export function resolveMasterKey(version: number, env: VaultEnv = process.env): Buffer {
  if (!Number.isInteger(version) || version < 1) {
    throw new Error("Invalid vault key version.");
  }
  const raw = env[`VAULT_MASTER_KEY_V${version}`];
  if (!raw || !raw.trim()) {
    throw new Error(`Master key VAULT_MASTER_KEY_V${version} is not configured.`);
  }
  return parseMasterKey(raw, version);
}

export function activeMasterKeyVersion(env: VaultEnv = process.env): number {
  const explicit = Number(env.VAULT_ACTIVE_KEY_VERSION);
  if (Number.isInteger(explicit) && explicit >= 1) return explicit;
  if (env.VAULT_MASTER_KEY_V2?.trim()) return 2;
  return 1;
}

export function maskApiKey(plaintextKey: string): string {
  const trimmed = plaintextKey.trim();
  if (trimmed.length <= 8) return "****";
  return `${trimmed.slice(0, 3)}...${trimmed.slice(-4)}`;
}

/**
 * Redacts Gemini, OpenAI, Anthropic, DeepSeek, and caller-supplied secrets
 * from logs, stdout/stderr, and error messages.
 */
export function redactDevSecrets(text: string, extraSecrets: string[] = []): string {
  if (!text) return "";
  let out = redactSecrets(text, extraSecrets);
  out = out
    .replace(/sk-ant-[0-9A-Za-z_-]{12,}/g, "[REDACTED_KEY]")
    .replace(/sk-proj-[0-9A-Za-z_-]{12,}/g, "[REDACTED_KEY]")
    .replace(/sk-[0-9A-Za-z_-]{16,}/g, "[REDACTED_KEY]");
  return out;
}

export function encryptApiKey(
  input: {
    userId: string;
    provider: DevProviderId;
    keyId: string;
    plaintextKey: string;
    keyVersion?: number;
  },
  env: VaultEnv = process.env
): EncryptedVaultRecord {
  const plaintext = (input.plaintextKey || "").trim();
  if (plaintext.length < 8) {
    throw new Error("API key is too short.");
  }
  const keyVersion = input.keyVersion ?? activeMasterKeyVersion(env);
  const masterKey = resolveMasterKey(keyVersion, env);
  const iv = randomBytes(IV_BYTES);
  const aad = buildVaultAad(input.userId, input.provider, input.keyId);

  const cipher = createCipheriv(ALGO, masterKey, iv);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    userId: input.userId.trim(),
    provider: input.provider,
    keyId: input.keyId.trim(),
    encryptedKey: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    keyVersion,
    keyHint: maskApiKey(plaintext),
  };
}

export function decryptApiKey(
  record: EncryptedVaultRecord,
  requestingUserId: string,
  env: VaultEnv = process.env
): string {
  if (!requestingUserId || record.userId !== requestingUserId.trim()) {
    throw new Error("Forbidden: cross-user credential access denied.");
  }
  const masterKey = resolveMasterKey(record.keyVersion, env);
  const iv = Buffer.from(record.iv, "base64");
  const authTag = Buffer.from(record.authTag, "base64");
  const ciphertext = Buffer.from(record.encryptedKey, "base64");
  const aad = buildVaultAad(record.userId, record.provider, record.keyId);

  const decipher = createDecipheriv(ALGO, masterKey, iv);
  decipher.setAAD(aad);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

export function rotateEncryptedRecord(
  record: EncryptedVaultRecord,
  requestingUserId: string,
  targetVersion?: number,
  env: VaultEnv = process.env
): EncryptedVaultRecord {
  const nextVersion = targetVersion ?? activeMasterKeyVersion(env);
  const plaintext = decryptApiKey(record, requestingUserId, env);
  return encryptApiKey(
    {
      userId: record.userId,
      provider: record.provider,
      keyId: record.keyId,
      plaintextKey: plaintext,
      keyVersion: nextVersion,
    },
    env
  );
}
