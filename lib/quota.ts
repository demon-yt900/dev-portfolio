/**
 * Server-side daily quota for the portfolio assistant.
 *
 * Defaults: 5 questions per visitor per day, 20 per IP per day and 500 per
 * deployment per day. The day rolls over at midnight in AI_QUOTA_TIMEZONE
 * (default Asia/Kolkata).
 *
 * Stores:
 * - redis  : Upstash REST (recommended on Vercel; atomic Lua script)
 * - file   : .data/ai-quota.json (default locally; survives restarts)
 * - memory : last-resort fallback (per instance; does not survive restarts)
 *
 * The Redis path uses one Lua script so concurrent requests cannot exceed the
 * limit. The file/memory paths serialize access with an in-process mutex.
 */

import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

export type QuotaReason = "visitor" | "ip" | "global" | null;

export type QuotaSnapshot = {
  limit: number;
  used: number;
  remaining: number;
  resetAt: number;
  resetAtIso: string;
  dayKey: string;
  timezone: string;
};

export type QuotaResult = {
  allowed: boolean;
  reason: QuotaReason;
  quota: QuotaSnapshot;
  ipUsed: number;
  globalUsed: number;
};

export type QuotaOptions = {
  now?: number;
  visitorLimit?: number;
  ipLimit?: number;
  globalLimit?: number;
  timezone?: string;
  store?: "auto" | "redis" | "file" | "memory";
  filePath?: string;
};

const DEFAULT_VISITOR_LIMIT = 5;
const DEFAULT_IP_LIMIT = 20;
const DEFAULT_GLOBAL_LIMIT = 500;
const DEFAULT_TIMEZONE = "Asia/Kolkata";
const REDIS_TIMEOUT_MS = 4_000;

type Config = {
  visitorLimit: number;
  ipLimit: number;
  globalLimit: number;
  timezone: string;
  store: "redis" | "file" | "memory";
  filePath: string;
  redisUrl: string;
  redisToken: string;
};

type FileBucket = { count: number; expiresAt: number };
type FileState = Record<string, FileBucket>;

const memoryState: FileState = {};
let fileLock: Promise<unknown> = Promise.resolve();

function envNumber(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export function resolveConfig(overrides: QuotaOptions = {}): Config {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL || "";
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || "";
  let store = overrides.store || (process.env.QUOTA_STORE as Config["store"] | undefined) || "auto";

  if (store === "auto") {
    if (redisUrl && redisToken) store = "redis";
    else if (process.env.VERCEL) store = "memory";
    else store = "file";
  }
  if (store === "redis" && (!redisUrl || !redisToken)) {
    throw new Error("QUOTA_STORE=redis requires UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.");
  }

  return {
    visitorLimit: overrides.visitorLimit ?? envNumber("AI_VISITOR_DAILY_LIMIT", DEFAULT_VISITOR_LIMIT),
    ipLimit: overrides.ipLimit ?? envNumber("AI_IP_DAILY_LIMIT", DEFAULT_IP_LIMIT),
    globalLimit: overrides.globalLimit ?? envNumber("AI_GLOBAL_DAILY_LIMIT", DEFAULT_GLOBAL_LIMIT),
    timezone: overrides.timezone || process.env.AI_QUOTA_TIMEZONE || DEFAULT_TIMEZONE,
    store: store as Config["store"],
    filePath:
      overrides.filePath ||
      process.env.QUOTA_FILE_PATH ||
      path.join(process.cwd(), ".data", "ai-quota.json"),
    redisUrl,
    redisToken,
  };
}

/** Calendar day key (YYYY-MM-DD) in the configured timezone. */
export function getDayKey(now: number, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(now));
  const get = (type: string) => parts.find((part) => part.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * Epoch milliseconds of the next local midnight. The offset is derived from
 * the current wall clock in the target timezone. Asia/Kolkata has no DST; for
 * DST zones the reset may be off by the transition hour on one day per year.
 */
export function getResetAt(now: number, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(now));
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  const asIfUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second")
  );
  const offset = asIfUtc - now;
  return Date.UTC(get("year"), get("month") - 1, get("day") + 1, 0, 0, 0) - offset;
}

export function hashIp(ip: string): string {
  if (!ip || ip === "unknown") return "unknown";
  return createHash("sha256").update(ip).digest("hex").slice(0, 24);
}

function keys(dayKey: string, visitorId: string, ip: string) {
  return {
    visitor: `dev:ai:q:${dayKey}:v:${visitorId}`,
    ip: `dev:ai:q:${dayKey}:ip:${hashIp(ip)}`,
    global: `dev:ai:q:${dayKey}:global`,
  };
}

function ttlSeconds(now: number, resetAt: number): number {
  return Math.max(60, Math.ceil((resetAt - now) / 1000) + 3_600);
}

function snapshot(
  config: Config,
  dayKey: string,
  resetAt: number,
  used: number
): QuotaSnapshot {
  const safeUsed = Math.max(0, Math.min(config.visitorLimit, used));
  return {
    limit: config.visitorLimit,
    used: safeUsed,
    remaining: Math.max(0, config.visitorLimit - safeUsed),
    resetAt,
    resetAtIso: new Date(resetAt).toISOString(),
    dayKey,
    timezone: config.timezone,
  };
}

/* ------------------------------------------------------------------ Redis */

async function redisCommand(args: string[]): Promise<unknown> {
  const config = resolveConfig();
  const response = await fetch(config.redisUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.redisToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Quota store returned HTTP ${response.status}.`);
  const data = (await response.json()) as { result?: unknown; error?: string };
  if (data.error) throw new Error(data.error);
  return data.result;
}

const CONSUME_SCRIPT = `
local v = redis.call('INCR', KEYS[1])
if v > tonumber(ARGV[1]) then
  redis.call('DECR', KEYS[1])
  return -1
end
local ip = redis.call('INCR', KEYS[2])
if ip > tonumber(ARGV[2]) then
  redis.call('DECR', KEYS[1])
  redis.call('DECR', KEYS[2])
  return -2
end
local g = redis.call('INCR', KEYS[3])
if g > tonumber(ARGV[3]) then
  redis.call('DECR', KEYS[1])
  redis.call('DECR', KEYS[2])
  redis.call('DECR', KEYS[3])
  return -3
end
redis.call('EXPIRE', KEYS[1], ARGV[4])
redis.call('EXPIRE', KEYS[2], ARGV[4])
redis.call('EXPIRE', KEYS[3], ARGV[4])
return v
`;

const REFUND_SCRIPT = `
for i = 1, 3 do
  local n = tonumber(redis.call('GET', KEYS[i]) or '0')
  if n > 0 then redis.call('DECR', KEYS[i]) end
end
return 1
`;

/* -------------------------------------------------------------- file/memory */

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = fileLock.then(fn, fn);
  fileLock = run.catch(() => undefined);
  return run;
}

async function readFileState(filePath: string): Promise<FileState> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as FileState;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function writeFileState(filePath: string, state: FileState): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(state), { mode: 0o600 });
  await fs.rename(tmp, filePath);
}

function prune(state: FileState, now: number): FileState {
  for (const key of Object.keys(state)) {
    if (!state[key] || state[key].expiresAt <= now) delete state[key];
  }
  return state;
}

async function localConsume(
  config: Config,
  keySet: ReturnType<typeof keys>,
  now: number,
  resetAt: number
): Promise<QuotaResult> {
  const ttl = ttlSeconds(now, resetAt);
  const expiresAt = now + ttl * 1000;

  return withLock(async () => {
    const isFile = config.store === "file";
    const state = isFile ? prune(await readFileState(config.filePath), now) : prune(memoryState, now);
    const used = state[keySet.visitor]?.count || 0;
    const ipUsed = state[keySet.ip]?.count || 0;
    const globalUsed = state[keySet.global]?.count || 0;

    let reason: QuotaReason = null;
    if (used >= config.visitorLimit) reason = "visitor";
    else if (ipUsed >= config.ipLimit) reason = "ip";
    else if (globalUsed >= config.globalLimit) reason = "global";

    if (reason) {
      return {
        allowed: false,
        reason,
        quota: snapshot(config, keySet.visitor.split(":")[3], resetAt, used),
        ipUsed,
        globalUsed,
      };
    }

    state[keySet.visitor] = { count: used + 1, expiresAt };
    state[keySet.ip] = { count: ipUsed + 1, expiresAt };
    state[keySet.global] = { count: globalUsed + 1, expiresAt };
    if (isFile) await writeFileState(config.filePath, state);

    return {
      allowed: true,
      reason: null,
      quota: snapshot(config, keySet.visitor.split(":")[3], resetAt, used + 1),
      ipUsed: ipUsed + 1,
      globalUsed: globalUsed + 1,
    };
  });
}

async function localRefund(
  config: Config,
  keySet: ReturnType<typeof keys>
): Promise<void> {
  await withLock(async () => {
    const isFile = config.store === "file";
    const state = isFile ? await readFileState(config.filePath) : memoryState;
    for (const key of Object.values(keySet)) {
      const bucket = state[key];
      if (bucket && bucket.count > 0) bucket.count -= 1;
    }
    if (isFile) await writeFileState(config.filePath, state);
  });
}

/* ------------------------------------------------------------------ public */

export async function consumeQuota(
  visitorId: string,
  ip: string,
  options: QuotaOptions = {}
): Promise<QuotaResult> {
  const config = resolveConfig(options);
  const now = options.now ?? Date.now();
  const dayKey = getDayKey(now, config.timezone);
  const resetAt = getResetAt(now, config.timezone);
  const keySet = keys(dayKey, visitorId, ip);

  if (config.store === "redis") {
    const ttl = ttlSeconds(now, resetAt);
    const result = Number(
      await redisCommand([
        "EVAL",
        CONSUME_SCRIPT,
        "3",
        keySet.visitor,
        keySet.ip,
        keySet.global,
        String(config.visitorLimit),
        String(config.ipLimit),
        String(config.globalLimit),
        String(ttl),
      ])
    );
    const allowed = result >= 0;
    const reason: QuotaReason = result === -1 ? "visitor" : result === -2 ? "ip" : result === -3 ? "global" : null;
    const [visitorUsedRaw, ipUsedRaw, globalUsedRaw] = (await redisCommand([
      "MGET",
      keySet.visitor,
      keySet.ip,
      keySet.global,
    ])) as (string | null)[];
    const used = Number(visitorUsedRaw || 0);
    return {
      allowed,
      reason,
      quota: snapshot(config, dayKey, resetAt, used),
      ipUsed: Number(ipUsedRaw || 0),
      globalUsed: Number(globalUsedRaw || 0),
    };
  }

  return localConsume(config, keySet, now, resetAt);
}

export async function refundQuota(
  visitorId: string,
  ip: string,
  options: QuotaOptions = {}
): Promise<void> {
  const config = resolveConfig(options);
  const now = options.now ?? Date.now();
  const dayKey = getDayKey(now, config.timezone);
  const keySet = keys(dayKey, visitorId, ip);

  if (config.store === "redis") {
    await redisCommand([
      "EVAL",
      REFUND_SCRIPT,
      "3",
      keySet.visitor,
      keySet.ip,
      keySet.global,
    ]);
    return;
  }
  await localRefund(config, keySet);
}

export async function getQuota(
  visitorId: string,
  ip: string,
  options: QuotaOptions = {}
): Promise<QuotaResult> {
  const config = resolveConfig(options);
  const now = options.now ?? Date.now();
  const dayKey = getDayKey(now, config.timezone);
  const resetAt = getResetAt(now, config.timezone);
  const keySet = keys(dayKey, visitorId, ip);

  let used = 0;
  let ipUsed = 0;
  let globalUsed = 0;

  if (config.store === "redis") {
    const [v, i, g] = (await redisCommand([
      "MGET",
      keySet.visitor,
      keySet.ip,
      keySet.global,
    ])) as (string | null)[];
    used = Number(v || 0);
    ipUsed = Number(i || 0);
    globalUsed = Number(g || 0);
  } else {
    const state = config.store === "file" ? await readFileState(config.filePath) : memoryState;
    used = state[keySet.visitor]?.count || 0;
    ipUsed = state[keySet.ip]?.count || 0;
    globalUsed = state[keySet.global]?.count || 0;
  }

  const reason: QuotaReason =
    used >= config.visitorLimit ? "visitor" : ipUsed >= config.ipLimit ? "ip" : globalUsed >= config.globalLimit ? "global" : null;

  return {
    allowed: reason === null,
    reason,
    quota: snapshot(config, dayKey, resetAt, used),
    ipUsed,
    globalUsed,
  };
}

export function quotaMessage(limit = resolveConfig().visitorLimit): string {
  return `You have used all ${limit} free questions for today. Come back tomorrow to continue chatting!`;
}

export function describeQuota(): string {
  const config = resolveConfig();
  return `${config.visitorLimit} questions per visitor per day, reset at midnight ${config.timezone}.`;
}
