/**
 * Durable request idempotency & fenced atomic locking for BYO AI.
 *
 * Prevents duplicate generation and duplicate billing under concurrent retries
 * or browser reconnects, and uses an ownership/fencing token so an expired
 * lock's stale worker cannot overwrite a newer worker's idempotency record.
 */

import { randomUUID } from "node:crypto";
import { redactSecrets } from "./gemini";
import { resolveRedisCredentials } from "./redis-credentials";

export type IdempotencyState = "in_progress" | "completed" | "partial" | "failed";

export type IdempotencyRecord = {
  state: IdempotencyState;
  turnId: string;
  attemptId: string;
  quotaConsumed: boolean;
  quotaRefunded: boolean;
  responseText?: string;
  error?: string;
  updatedAt: number;
};

export type IdempotencyOptions = {
  now?: number;
  store?: "auto" | "redis" | "memory";
  lockTtlMs?: number;
  recordTtlSeconds?: number;
  secretsToRedact?: string[];
};

const REDIS_TIMEOUT_MS = 4_000;
const DEFAULT_LOCK_TTL_MS = 65_000; // Slightly > Vercel 60s maxDuration
const DEFAULT_RECORD_TTL_SECONDS = 86_400; // 24 hours
export const MAX_STORED_RESPONSE_CHARS = 32_000;

type MemBox = { value: string; expiresAt: number };
const memLocks = new Map<string, MemBox>();
const memRecords = new Map<string, MemBox>();

export function clearIdempotencyMemoryForTests(): void {
  memLocks.clear();
  memRecords.clear();
}

function resolveStore(options: IdempotencyOptions = {}) {
  const redis = resolveRedisCredentials();
  const mode = options.store || "auto";
  if (mode === "memory") return { store: "memory" as const, url: "", token: "" };
  if (mode === "redis" || (mode === "auto" && redis)) {
    if (!redis) {
      throw new Error(
        "Redis idempotency requires UPSTASH_REDIS_REST_* or KV_REST_API_* credentials."
      );
    }
    return { store: "redis" as const, url: redis.url, token: redis.token };
  }
  return { store: "memory" as const, url: "", token: "" };
}

async function redisCmd(args: (string | number)[], url: string, token: string): Promise<unknown> {
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args.map(String)),
    signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Idempotency Redis returned HTTP ${res.status}.`);
  const data = (await res.json()) as { result?: unknown; error?: string };
  if (data.error) throw new Error(data.error);
  return data.result;
}

function lockKey(subjectId: string, clientRequestId: string): string {
  return `byo:req:lock:${subjectId}:${clientRequestId}`;
}

function recordKey(subjectId: string, clientRequestId: string): string {
  return `byo:req:rec:${subjectId}:${clientRequestId}`;
}

const UNLOCK_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

const FENCED_WRITE_SCRIPT = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then
  return 0
end
redis.call('SET', KEYS[2], ARGV[2], 'EX', tonumber(ARGV[3]))
return 1
`;

function sanitizeRecord(
  record: IdempotencyRecord,
  secretsToRedact: string[] = []
): IdempotencyRecord {
  const out: IdempotencyRecord = {
    state: record.state,
    turnId: record.turnId,
    attemptId: record.attemptId,
    quotaConsumed: record.quotaConsumed,
    quotaRefunded: record.quotaRefunded,
    updatedAt: record.updatedAt,
  };
  if (typeof record.responseText === "string" && record.responseText.length > 0) {
    out.responseText = redactSecrets(record.responseText, secretsToRedact).slice(
      0,
      MAX_STORED_RESPONSE_CHARS
    );
  }
  if (typeof record.error === "string" && record.error.length > 0) {
    out.error = redactSecrets(record.error, secretsToRedact).slice(0, 500);
  }
  return out;
}

export async function acquireRequestLock(
  subjectId: string,
  clientRequestId: string,
  options: IdempotencyOptions = {}
): Promise<{ acquired: boolean; ownerToken: string }> {
  const now = options.now ?? Date.now();
  const ttlMs = options.lockTtlMs ?? DEFAULT_LOCK_TTL_MS;
  const ownerToken = randomUUID();
  const lKey = lockKey(subjectId, clientRequestId);
  const storeCfg = resolveStore(options);

  if (storeCfg.store === "redis") {
    const res = await redisCmd(
      ["SET", lKey, ownerToken, "NX", "PX", ttlMs],
      storeCfg.url,
      storeCfg.token
    );
    return { acquired: res === "OK", ownerToken };
  }

  const existing = memLocks.get(lKey);
  if (existing && existing.expiresAt > now) {
    return { acquired: false, ownerToken };
  }
  memLocks.set(lKey, { value: ownerToken, expiresAt: now + ttlMs });
  return { acquired: true, ownerToken };
}

export async function releaseRequestLock(
  subjectId: string,
  clientRequestId: string,
  ownerToken: string,
  options: IdempotencyOptions = {}
): Promise<boolean> {
  const lKey = lockKey(subjectId, clientRequestId);
  const storeCfg = resolveStore(options);

  if (storeCfg.store === "redis") {
    const res = await redisCmd(
      ["EVAL", UNLOCK_SCRIPT, 1, lKey, ownerToken],
      storeCfg.url,
      storeCfg.token
    );
    return Number(res) === 1;
  }

  const existing = memLocks.get(lKey);
  if (existing && existing.value === ownerToken) {
    memLocks.delete(lKey);
    return true;
  }
  return false;
}

export async function getIdempotencyRecord(
  subjectId: string,
  clientRequestId: string,
  options: IdempotencyOptions = {}
): Promise<IdempotencyRecord | null> {
  const now = options.now ?? Date.now();
  const rKey = recordKey(subjectId, clientRequestId);
  const storeCfg = resolveStore(options);

  let raw: string | null = null;
  if (storeCfg.store === "redis") {
    raw = (await redisCmd(["GET", rKey], storeCfg.url, storeCfg.token)) as string | null;
  } else {
    const box = memRecords.get(rKey);
    if (box && box.expiresAt > now) raw = box.value;
    else if (box) memRecords.delete(rKey);
  }

  if (!raw) return null;
  try {
    return JSON.parse(raw) as IdempotencyRecord;
  } catch {
    return null;
  }
}

/**
 * Fenced write: only updates the idempotency record if `ownerToken` still
 * owns the active execution lock, preventing stale workers from overwriting
 * newer attempts.
 */
export async function writeIdempotencyRecord(
  subjectId: string,
  clientRequestId: string,
  ownerToken: string,
  record: IdempotencyRecord,
  options: IdempotencyOptions = {}
): Promise<boolean> {
  const now = options.now ?? Date.now();
  const ttlSec = options.recordTtlSeconds ?? DEFAULT_RECORD_TTL_SECONDS;
  const lKey = lockKey(subjectId, clientRequestId);
  const rKey = recordKey(subjectId, clientRequestId);
  const payload = JSON.stringify(sanitizeRecord(record, options.secretsToRedact));
  const storeCfg = resolveStore(options);

  if (storeCfg.store === "redis") {
    const res = await redisCmd(
      ["EVAL", FENCED_WRITE_SCRIPT, 2, lKey, rKey, ownerToken, payload, ttlSec],
      storeCfg.url,
      storeCfg.token
    );
    return Number(res) === 1;
  }

  const lock = memLocks.get(lKey);
  if (!lock || lock.expiresAt <= now || lock.value !== ownerToken) {
    return false;
  }
  memRecords.set(rKey, { value: payload, expiresAt: now + ttlSec * 1000 });
  return true;
}
