/**
 * Outbound WSS Relay Protocol, Anti-Replay & Reconnect Backoff.
 */

import { verifySecretTokenHash } from "./pairing";
import type {
  McpRelayMessage,
  McpRelayMessageType,
  McpRelaySession,
} from "./types";

export const MAX_RELAY_MESSAGE_BYTES = 256 * 1024; // 256 KB
export const MAX_MESSAGE_AGE_MS = 60_000; // 60s replay window
export const DEFAULT_MAX_RECONNECT_RETRIES = 5;

const VALID_TYPES = new Set<McpRelayMessageType>([
  "pair_hello",
  "auth_session",
  "mcp_request",
  "mcp_response",
  "ping",
  "pong",
  "error",
]);

export class ReplayProtectionWindow {
  private readonly seen = new Map<string, number>();
  private readonly windowMs: number;

  constructor(windowMs = MAX_MESSAGE_AGE_MS) {
    this.windowMs = windowMs;
  }

  checkAndRecord(messageId: string, timestamp: number, now = Date.now()): void {
    // Prune expired entries
    for (const [id, ts] of this.seen.entries()) {
      if (now - ts > this.windowMs) {
        this.seen.delete(id);
      }
    }

    if (Math.abs(now - timestamp) > this.windowMs) {
      throw new Error("Relay message timestamp is expired or outside allowed skew.");
    }
    if (this.seen.has(messageId)) {
      throw new Error("Duplicate or replayed relay message rejected.");
    }
    this.seen.set(messageId, timestamp);
  }
}

export function validateRelayMessage(
  raw: string,
  maxBytes = MAX_RELAY_MESSAGE_BYTES
): McpRelayMessage {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new Error("Empty WSS relay message.");
  }
  if (Buffer.byteLength(raw, "utf8") > maxBytes) {
    throw new Error(`WSS relay message exceeds ${maxBytes} bytes.`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Malformed JSON in WSS relay message.");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("WSS relay message must be a JSON object.");
  }

  const obj = parsed as Record<string, unknown>;
  const messageId = typeof obj.messageId === "string" ? obj.messageId.trim() : "";
  const type = typeof obj.type === "string" ? (obj.type as McpRelayMessageType) : null;
  const sessionId = typeof obj.sessionId === "string" ? obj.sessionId.trim() : "";
  const connectionId =
    typeof obj.connectionId === "string" ? obj.connectionId.trim() : "";
  const timestamp = typeof obj.timestamp === "number" ? obj.timestamp : NaN;

  if (!messageId || messageId.length > 128) {
    throw new Error("Invalid relay messageId.");
  }
  if (!type || !VALID_TYPES.has(type)) {
    throw new Error("Unsupported relay message type.");
  }
  if (!sessionId || !connectionId) {
    throw new Error("Relay message missing sessionId or connectionId.");
  }
  if (!Number.isFinite(timestamp)) {
    throw new Error("Relay message missing numeric timestamp.");
  }
  if (
    obj.payload !== undefined &&
    (typeof obj.payload !== "object" || obj.payload === null || Array.isArray(obj.payload))
  ) {
    throw new Error("Relay message payload must be an object.");
  }

  return {
    messageId,
    type,
    sessionId,
    connectionId,
    timestamp,
    payload: obj.payload as Record<string, unknown> | undefined,
  };
}

export function authorizeRelayFrame(opts: {
  rawMessage: string;
  session: McpRelaySession;
  sessionSecret: string;
  requestingUserId: string;
  replayWindow: ReplayProtectionWindow;
  now?: number;
}): McpRelayMessage {
  const now = opts.now ?? Date.now();
  if (opts.session.revokedAt !== null || now >= opts.session.expiresAt) {
    throw new Error("Relay session is expired or revoked.");
  }
  if (opts.session.userId !== opts.requestingUserId.trim()) {
    throw new Error("Forbidden: cross-user relay access denied.");
  }
  if (!verifySecretTokenHash(opts.sessionSecret, opts.session.sessionSecretHash)) {
    throw new Error("Unauthorized: invalid relay session secret.");
  }

  const msg = validateRelayMessage(opts.rawMessage);
  if (
    msg.sessionId !== opts.session.sessionId ||
    msg.connectionId !== opts.session.connectionId
  ) {
    throw new Error("Forbidden: relay message session/connection mismatch.");
  }

  opts.replayWindow.checkAndRecord(msg.messageId, msg.timestamp, now);
  return msg;
}

/**
 * Computes exponential backoff with bounded jitter for WSS reconnects.
 * Returns `null` once `maxRetries` is reached.
 */
export function nextReconnectDelayMs(
  attempt: number,
  maxRetries = DEFAULT_MAX_RECONNECT_RETRIES,
  baseDelayMs = 1000,
  maxDelayMs = 30_000,
  jitterFactor = 0.2
): number | null {
  if (attempt < 0 || attempt >= maxRetries) {
    return null;
  }
  const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
  const jitter = Math.round(exp * Math.max(0, Math.min(1, jitterFactor)));
  return Math.min(maxDelayMs, exp + jitter);
}
