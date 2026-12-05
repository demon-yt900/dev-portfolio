/**
 * Outbound WSS Pairing & Short-Lived Session Manager.
 *
 * Security invariants:
 * - Pairing tokens are cryptographically random (256-bit) and NEVER stored in plaintext.
 * - Single-use only; max 5-minute TTL.
 * - Bound strictly to (userId, connectionId); cross-user redemption is rejected.
 * - Uses a clean `McpPairingStore` interface so Redis/Postgres adapters can be
 *   plugged in later without modifying Conversation Engine Redis behavior.
 */

import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { McpPairingRecord, McpRelaySession } from "./types";

export const MAX_PAIRING_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const DEFAULT_RELAY_SESSION_TTL_MS = 60 * 60 * 1000; // 60 minutes

export interface McpPairingStore {
  savePairing(record: McpPairingRecord): Promise<void>;
  getPairingByHash(tokenHash: string): Promise<McpPairingRecord | null>;
  markPairingUsed(tokenHash: string, usedAt: number): Promise<boolean>;
  saveSession(session: McpRelaySession): Promise<void>;
  getSession(sessionId: string): Promise<McpRelaySession | null>;
  revokeSession(sessionId: string, revokedAt: number): Promise<void>;
}

export class InMemoryMcpPairingStore implements McpPairingStore {
  private readonly pairings = new Map<string, McpPairingRecord>();
  private readonly sessions = new Map<string, McpRelaySession>();

  async savePairing(record: McpPairingRecord): Promise<void> {
    this.pairings.set(record.tokenHash, { ...record });
  }

  async getPairingByHash(tokenHash: string): Promise<McpPairingRecord | null> {
    const rec = this.pairings.get(tokenHash);
    return rec ? { ...rec } : null;
  }

  async markPairingUsed(tokenHash: string, usedAt: number): Promise<boolean> {
    const rec = this.pairings.get(tokenHash);
    if (!rec || rec.usedAt !== null) return false;
    rec.usedAt = usedAt;
    return true;
  }

  async saveSession(session: McpRelaySession): Promise<void> {
    this.sessions.set(session.sessionId, { ...session });
  }

  async getSession(sessionId: string): Promise<McpRelaySession | null> {
    const sess = this.sessions.get(sessionId);
    return sess ? { ...sess } : null;
  }

  async revokeSession(sessionId: string, revokedAt: number): Promise<void> {
    const sess = this.sessions.get(sessionId);
    if (sess) sess.revokedAt = revokedAt;
  }
}

export function hashSecretToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function verifySecretTokenHash(token: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashSecretToken(token), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export async function createPairingToken(opts: {
  userId: string;
  connectionId: string;
  store: McpPairingStore;
  ttlMs?: number;
  now?: number;
}): Promise<{ pairingToken: string; expiresAt: number }> {
  const userId = opts.userId.trim();
  const connectionId = opts.connectionId.trim();
  if (!userId || !connectionId) {
    throw new Error("userId and connectionId are required for MCP pairing.");
  }

  const now = opts.now ?? Date.now();
  const requestedTtl = opts.ttlMs ?? MAX_PAIRING_TTL_MS;
  const ttlMs = Math.max(1_000, Math.min(MAX_PAIRING_TTL_MS, requestedTtl));

  const pairingToken = randomBytes(32).toString("base64url");
  const record: McpPairingRecord = {
    tokenHash: hashSecretToken(pairingToken),
    userId,
    connectionId,
    createdAt: now,
    expiresAt: now + ttlMs,
    usedAt: null,
  };

  await opts.store.savePairing(record);
  return { pairingToken, expiresAt: record.expiresAt };
}

export async function redeemPairingToken(opts: {
  token: string;
  requestingUserId: string;
  connectionId?: string;
  store: McpPairingStore;
  now?: number;
  sessionTtlMs?: number;
}): Promise<{ session: McpRelaySession; sessionSecret: string }> {
  const rawToken = (opts.token || "").trim();
  if (!rawToken) {
    throw new Error("Pairing token is required.");
  }

  const now = opts.now ?? Date.now();
  const tokenHash = hashSecretToken(rawToken);
  const record = await opts.store.getPairingByHash(tokenHash);

  if (!record) {
    throw new Error("Invalid pairing token.");
  }
  if (record.userId !== opts.requestingUserId.trim()) {
    throw new Error("Forbidden: pairing token belongs to a different user.");
  }
  if (opts.connectionId && record.connectionId !== opts.connectionId.trim()) {
    throw new Error("Forbidden: pairing token is bound to a different connection.");
  }
  if (now >= record.expiresAt) {
    throw new Error("Pairing token has expired.");
  }
  if (record.usedAt !== null) {
    throw new Error("Pairing token has already been used.");
  }

  const marked = await opts.store.markPairingUsed(tokenHash, now);
  if (!marked) {
    throw new Error("Pairing token has already been used.");
  }

  const sessionSecret = randomBytes(32).toString("base64url");
  const session: McpRelaySession = {
    sessionId: randomUUID(),
    sessionSecretHash: hashSecretToken(sessionSecret),
    userId: record.userId,
    connectionId: record.connectionId,
    createdAt: now,
    expiresAt: now + (opts.sessionTtlMs ?? DEFAULT_RELAY_SESSION_TTL_MS),
    revokedAt: null,
  };

  await opts.store.saveSession(session);
  return { session, sessionSecret };
}
