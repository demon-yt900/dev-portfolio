/**
 * Server-side daily quota for the portfolio assistant.
 *
 * Defaults: 20 questions per visitor per day, 20 per IP per day and 500 per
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

import { createHmac, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { getSigningSecret } from "./visitor";
import { resolveRedisCredentials } from "./redis-credentials";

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
  requestId?: string;
};

const DEFAULT_ANON_VISITOR_LIMIT = 5;
const DEFAULT_AUTH_VISITOR_LIMIT = 50;
const DEFAULT_IP_LIMIT = 150;
const DEFAULT_GLOBAL_LIMIT = 1000;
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
  redisProvider: string | null;
};

export type QuotaStoreInfo = {
  store: Config["store"];
  shared: boolean;
  provider: string | null;
  visitorLimit: number;
  ipLimit: number;
  globalLimit: number;
  warning: string | null;
};

const warned = new Set<string>();

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(message);
}

type FileBucket = { count: number; expiresAt: number; status?: string };
type FileState = Record<string, FileBucket>;

const memoryState: FileState = {};
let fileLock: Promise<unknown> = Promise.resolve();

function envNumber(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export function resolveConfig(
  overrides: QuotaOptions = {},
  isAuthenticated = false
): Config {
  const redis = resolveRedisCredentials();
  const redisUrl = redis?.url || "";
  const redisToken = redis?.token || "";
  let store = overrides.store || (process.env.QUOTA_STORE as Config["store"] | undefined) || "auto";

  if (store === "auto") {
    if (redis) store = "redis";
    else if (process.env.VERCEL) store = "memory";
    else store = "file";
  }
  if (store === "redis" && !redis) {
    throw new Error(
      "QUOTA_STORE=redis requires UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN or KV_REST_API_URL/KV_REST_API_TOKEN."
    );
  }
  // The Vercel filesystem is read-only and per-instance. A file store there
  // would either fail every request with a 503 or silently enforce nothing.
  if (store === "file" && process.env.VERCEL) {
    warnOnce(
      "file-store-on-vercel",
      "QUOTA_STORE=file is not shared on Vercel; falling back to the per-instance memory store. Configure Redis for reliable quota enforcement."
    );
    store = "memory";
  }
  if (process.env.VERCEL && store !== "redis") {
    warnOnce(
      "memory-store-on-vercel",
      "AI quota is using a per-instance store on Vercel. Concurrent or cold-started instances can each allow the daily limit. Configure Upstash/Vercel KV (UPSTASH_* or KV_REST_API_*) for shared enforcement."
    );
  }

  const defaultVisitorLimit = isAuthenticated
    ? envNumber("AI_AUTH_VISITOR_DAILY_LIMIT", envNumber("AI_VISITOR_DAILY_LIMIT", DEFAULT_AUTH_VISITOR_LIMIT))
    : envNumber("AI_ANON_VISITOR_DAILY_LIMIT", DEFAULT_ANON_VISITOR_LIMIT);

  return {
    visitorLimit: overrides.visitorLimit ?? defaultVisitorLimit,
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
    redisProvider: redis?.provider || null,
  };
}

/**
 * Public, non-secret diagnostics for the status endpoint and the audit.
 * `shared` is true only when the store is visible to every serverless
 * instance; a per-instance store cannot enforce a deployment-wide limit.
 */
export function quotaStoreInfo(
  overrides: QuotaOptions = {},
  isAuthenticated = true
): QuotaStoreInfo {
  const config = resolveConfig(overrides, isAuthenticated);
  const shared = config.store === "redis";
  const warnings: string[] = [];
  if (process.env.VERCEL && !shared) {
    warnings.push(
      "Quota is stored per serverless instance, so a visitor routed to another instance or a cold start can receive a fresh limit."
    );
  }
  if (config.ipLimit > config.visitorLimit * 3) {
    warnings.push(
      `The per-IP limit (${config.ipLimit}) is much higher than the per-visitor limit (${config.visitorLimit}); clearing cookies allows proportionally more questions from one network.`
    );
  }
  const warning = warnings.length ? warnings.join(" ") : null;
  return {
    store: config.store,
    shared,
    provider: config.redisProvider,
    visitorLimit: config.visitorLimit,
    ipLimit: config.ipLimit,
    globalLimit: config.globalLimit,
    warning,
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

/**
 * Hash an IP with a server-side secret. An unsalted SHA-256 of an IPv4 address
 * is reversible by brute force; an HMAC with the visitor signing key keeps the
 * stored key pseudonymous while remaining stable for the day.
 */
export function hashIp(ip: string, secret: string): string {
  if (!ip || ip === "unknown") return "unknown";
  return createHmac("sha256", secret).update(`ip:${ip}`).digest("hex").slice(0, 24);
}

function keys(dayKey: string, visitorId: string, ipHash: string, requestId?: string) {
  return {
    visitor: `dev:ai:q:${dayKey}:v:${visitorId}`,
    ip: `dev:ai:q:${dayKey}:ip:${ipHash}`,
    global: `dev:ai:q:${dayKey}:global`,
    qguard: requestId ? `byo:req:qguard:${dayKey}:${visitorId}:${requestId}` : "",
  };
}

async function keysForDay(dayKey: string, visitorId: string, ip: string, requestId?: string) {
  const secret = await getSigningSecret();
  return keys(dayKey, visitorId, hashIp(ip, secret), requestId);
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
if KEYS[4] and KEYS[4] ~= '' then
  local existing = redis.call('GET', KEYS[4])
  if existing == 'consumed' or existing == 'refunded' then
    return tonumber(redis.call('GET', KEYS[1]) or '0')
  end
end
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
if KEYS[4] and KEYS[4] ~= '' then
  redis.call('SET', KEYS[4], 'consumed', 'EX', 86400)
end
return v
`;

const REFUND_SCRIPT = `
if KEYS[4] and KEYS[4] ~= '' then
  if redis.call('GET', KEYS[4]) ~= 'consumed' then
    return 0
  end
  redis.call('SET', KEYS[4], 'refunded', 'EX', 86400)
end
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
  dayKey: string,
  now: number,
  resetAt: number
): Promise<QuotaResult> {
  const ttl = ttlSeconds(now, resetAt);
  const expiresAt = now + ttl * 1000;

  return withLock(async () => {
    const isFile = config.store === "file";
    const state = isFile ? prune(await readFileState(config.filePath), now) : prune(memoryState, now);
    if (keySet.qguard && state[keySet.qguard]?.status) {
      const existingUsed = state[keySet.visitor]?.count || 0;
      return {
        allowed: true,
        reason: null,
        quota: snapshot(config, dayKey, resetAt, existingUsed),
        ipUsed: state[keySet.ip]?.count || 0,
        globalUsed: state[keySet.global]?.count || 0,
      };
    }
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
        quota: snapshot(config, dayKey, resetAt, used),
        ipUsed,
        globalUsed,
      };
    }

    state[keySet.visitor] = { count: used + 1, expiresAt };
    state[keySet.ip] = { count: ipUsed + 1, expiresAt };
    state[keySet.global] = { count: globalUsed + 1, expiresAt };
    if (keySet.qguard) {
      state[keySet.qguard] = { count: 1, expiresAt: now + 86_400_000, status: "consumed" };
    }
    if (isFile) await writeFileState(config.filePath, state);

    return {
      allowed: true,
      reason: null,
      quota: snapshot(config, dayKey, resetAt, used + 1),
      ipUsed: ipUsed + 1,
      globalUsed: globalUsed + 1,
    };
  });
}

async function localRefund(
  config: Config,
  keySet: ReturnType<typeof keys>
): Promise<boolean> {
  return withLock(async () => {
    const isFile = config.store === "file";
    const state = isFile ? await readFileState(config.filePath) : memoryState;
    if (keySet.qguard) {
      const guard = state[keySet.qguard];
      if (!guard || guard.status !== "consumed") return false;
      guard.status = "refunded";
    }
    for (const key of [keySet.visitor, keySet.ip, keySet.global]) {
      const bucket = state[key];
      if (bucket && bucket.count > 0) bucket.count -= 1;
    }
    if (isFile) await writeFileState(config.filePath, state);
    return true;
  });
}

/* ------------------------------------------------------------------ public */

export async function consumeQuota(
  visitorId: string,
  ip: string,
  options: QuotaOptions = {}
): Promise<QuotaResult> {
  const config = resolveConfig(options, visitorId.startsWith("google:"));
  const now = options.now ?? Date.now();
  const dayKey = getDayKey(now, config.timezone);
  const resetAt = getResetAt(now, config.timezone);
  const keySet = await keysForDay(dayKey, visitorId, ip, options.requestId);

  if (config.store === "redis") {
    const ttl = ttlSeconds(now, resetAt);
    const result = Number(
      await redisCommand([
        "EVAL",
        CONSUME_SCRIPT,
        keySet.qguard ? "4" : "3",
        keySet.visitor,
        keySet.ip,
        keySet.global,
        ...(keySet.qguard ? [keySet.qguard] : []),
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

  return localConsume(config, keySet, dayKey, now, resetAt);
}

export async function refundQuota(
  visitorId: string,
  ip: string,
  options: QuotaOptions = {}
): Promise<boolean> {
  const config = resolveConfig(options, visitorId.startsWith("google:"));
  const now = options.now ?? Date.now();
  const dayKey = getDayKey(now, config.timezone);
  const keySet = await keysForDay(dayKey, visitorId, ip, options.requestId);

  if (config.store === "redis") {
    const res = await redisCommand([
      "EVAL",
      REFUND_SCRIPT,
      keySet.qguard ? "4" : "3",
      keySet.visitor,
      keySet.ip,
      keySet.global,
      ...(keySet.qguard ? [keySet.qguard] : []),
    ]);
    return Number(res) === 1;
  }
  return localRefund(config, keySet);
}

export async function getQuota(
  visitorId: string,
  ip: string,
  options: QuotaOptions = {}
): Promise<QuotaResult> {
  const config = resolveConfig(options, visitorId.startsWith("google:"));
  const now = options.now ?? Date.now();
  const dayKey = getDayKey(now, config.timezone);
  const resetAt = getResetAt(now, config.timezone);
  const keySet = await keysForDay(dayKey, visitorId, ip);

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
    const activeCount = (key: string) => {
      const bucket = state[key];
      return bucket && bucket.expiresAt > now ? bucket.count : 0;
    };
    used = activeCount(keySet.visitor);
    ipUsed = activeCount(keySet.ip);
    globalUsed = activeCount(keySet.global);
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
