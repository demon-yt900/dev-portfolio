/**
 * Multi-key Gemini API pool with health tracking, project-level quota grouping,
 * structured error classification, and global budget/emergency-disable guards.
 *
 * Server-only: never import from a client component or log raw API keys.
 */

import { getDayKey, getResetAt } from "./quota";
import { resolveRedisCredentials } from "./redis-credentials";
import { estimateGeminiCostUsd, redactSecrets } from "./gemini";

export type KeyHealthState =
  | "healthy"
  | "cooldown"
  | "exhausted_daily"
  | "billing_blocked"
  | "invalid";

export type GeminiErrorClass =
  | "key_invalid"
  | "billing_disabled"
  | "rpm_tpm_limit"
  | "rpd_exhausted"
  | "temp_failure";

export type PoolKeyEntry = {
  id: string; // "01".."20" or "00" (legacy GEMINI_API_KEY)
  apiKey: string;
  projectId: string;
  projectMapped: boolean;
};

export type PoolRuntimeConfig = {
  emergencyDisabled: boolean;
  poolEnabled: boolean;
  globalDailyTokenLimit: number;
  globalDailyUsdCap: number;
};

export type PoolHealthSummary = {
  configured: number;
  healthy: number;
  poolEnabled: boolean;
  emergencyDisabled: boolean;
  store: "redis" | "memory";
};

export type PoolOptions = {
  now?: number;
  timezone?: string;
  store?: "auto" | "redis" | "memory";
  keys?: PoolKeyEntry[];
};

const REDIS_TIMEOUT_MS = 4_000;
const DEFAULT_TIMEZONE = "Asia/Kolkata";
const DEFAULT_GLOBAL_TOKEN_LIMIT = 2_000_000;
const DEFAULT_GLOBAL_USD_CAP = 5.0;
const CONFIG_CACHE_TTL_MS = 2_000;

type MemRecord = { value: string; expiresAt: number };
const memStore = new Map<string, MemRecord>();
let memCursor = 0;

let cachedRuntimeConfig: { value: PoolRuntimeConfig; fetchedAt: number } | null = null;

function envPositiveNumber(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function loadPoolKeys(overrideKeys?: PoolKeyEntry[]): PoolKeyEntry[] {
  if (overrideKeys) return overrideKeys;

  let projectMap: Record<string, string> = {};
  const rawMap = process.env.GEMINI_KEY_PROJECTS_JSON?.trim();
  if (rawMap) {
    try {
      const parsed = JSON.parse(rawMap) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        projectMap = parsed as Record<string, string>;
      }
    } catch {
      console.warn("GEMINI_KEY_PROJECTS_JSON is not valid JSON; ignoring project mapping.");
    }
  }

  const entries: PoolKeyEntry[] = [];
  for (let i = 1; i <= 20; i += 1) {
    const id = String(i).padStart(2, "0");
    const raw = process.env[`GEMINI_API_KEY_${id}`]?.trim();
    if (!raw || /\s/.test(raw)) continue;
    const mapped = typeof projectMap[id] === "string" && projectMap[id].trim().length > 0;
    entries.push({
      id,
      apiKey: raw,
      projectId: mapped ? projectMap[id].trim() : `unmapped-${id}`,
      projectMapped: mapped,
    });
  }

  if (entries.length === 0) {
    const fallback = process.env.GEMINI_API_KEY?.trim();
    if (fallback && !/\s/.test(fallback)) {
      entries.push({
        id: "00",
        apiKey: fallback,
        projectId: "unmapped-00",
        projectMapped: false,
      });
    }
  }
  return entries;
}

export function allPoolSecrets(keys = loadPoolKeys()): string[] {
  return keys.map((k) => k.apiKey);
}

function resolvePoolStore(options: PoolOptions = {}) {
  const redis = resolveRedisCredentials();
  const mode = options.store || "auto";
  if (mode === "memory") return { store: "memory" as const, url: "", token: "" };
  if (mode === "redis" || (mode === "auto" && redis)) {
    if (!redis) {
      throw new Error(
        "Redis store requested for Gemini pool without UPSTASH_REDIS_REST_* or KV_REST_API_* credentials."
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
  if (!res.ok) throw new Error(`Pool Redis returned HTTP ${res.status}.`);
  const data = (await res.json()) as { result?: unknown; error?: string };
  if (data.error) throw new Error(data.error);
  return data.result;
}

function memGet(key: string, now: number): string | null {
  const rec = memStore.get(key);
  if (!rec) return null;
  if (rec.expiresAt > 0 && rec.expiresAt <= now) {
    memStore.delete(key);
    return null;
  }
  return rec.value;
}

function memSet(key: string, value: string, ttlSeconds: number, now: number): void {
  const expiresAt = ttlSeconds > 0 ? now + ttlSeconds * 1000 : 0;
  memStore.set(key, { value, expiresAt });
}

export function clearPoolMemoryForTests(): void {
  memStore.clear();
  memCursor = 0;
  cachedRuntimeConfig = null;
}

/**
 * Classify a Gemini HTTP/network error into one of 5 actionable categories.
 * Uncertain 429/403 payloads never trigger project-wide blocking.
 */
export function classifyGeminiError(
  status: number,
  rawBody: string,
  networkError = false
): GeminiErrorClass {
  if (networkError || status === 0 || status >= 500 || status === 404 || status === 408) {
    return "temp_failure";
  }

  let message = rawBody || "";
  let errorStatus = "";
  const reasons: string[] = [];
  const quotaIds: string[] = [];

  try {
    const parsed = JSON.parse(rawBody) as {
      error?: {
        message?: unknown;
        status?: unknown;
        details?: Array<{
          reason?: unknown;
          violations?: Array<{ quotaId?: unknown }>;
        }>;
      };
    };
    if (parsed?.error) {
      if (typeof parsed.error.message === "string") message = parsed.error.message;
      if (typeof parsed.error.status === "string") errorStatus = parsed.error.status;
      if (Array.isArray(parsed.error.details)) {
        for (const d of parsed.error.details) {
          if (typeof d?.reason === "string") reasons.push(d.reason);
          if (Array.isArray(d?.violations)) {
            for (const v of d.violations) {
              if (typeof v?.quotaId === "string") quotaIds.push(v.quotaId);
            }
          }
        }
      }
    }
  } catch {
    /* rawBody is plain text */
  }

  const combined = `${errorStatus} ${reasons.join(" ")} ${quotaIds.join(" ")} ${message}`.toLowerCase();

  if (
    reasons.some((r) => /API_KEY_INVALID|API_KEY_NOT_FOUND|API_KEY_EXPIRED/i.test(r)) ||
    /api key not valid|api_key_invalid|expired api key|invalid api key/.test(combined)
  ) {
    return "key_invalid";
  }

  if (
    reasons.some((r) => /BILLING_DISABLED|ACCOUNT_STATE_INVALID/i.test(r)) ||
    /billing.*disabled|enable billing|billing account/.test(combined)
  ) {
    return "billing_disabled";
  }

  if (status === 401) return "key_invalid";

  if (status === 429 || errorStatus === "RESOURCE_EXHAUSTED") {
    const quotaText = quotaIds.join(" ").toLowerCase();
    if (/perday|daily|rpd/.test(quotaText) || /\bper day\b|\bdaily quota\b|\brpd\b/.test(combined)) {
      return "rpd_exhausted";
    }
    if (
      /perminute|rpm|tpm|tokenspermin|requestspermin/.test(quotaText) ||
      /per minute|rate limit|rpm|tpm/.test(combined)
    ) {
      return "rpm_tpm_limit";
    }
    // Ambiguous 429: treat conservatively as short single-key cooldown.
    return "rpm_tpm_limit";
  }

  if (status === 403) return "temp_failure";
  return "temp_failure";
}

export async function getRuntimePoolConfig(options: PoolOptions = {}): Promise<PoolRuntimeConfig> {
  const now = options.now ?? Date.now();
  const envPoolDisabled = process.env.GEMINI_POOL_DISABLED === "true";
  const globalDailyTokenLimit = envPositiveNumber(
    "AI_GLOBAL_DAILY_TOKEN_LIMIT",
    DEFAULT_GLOBAL_TOKEN_LIMIT
  );
  const globalDailyUsdCap = envPositiveNumber("AI_GLOBAL_DAILY_USD_CAP", DEFAULT_GLOBAL_USD_CAP);

  const storeCfg = resolvePoolStore(options);
  if (storeCfg.store === "memory") {
    const emergency = memGet("byo:config:emergency_disable", now) === "true";
    const poolFlag = memGet("byo:config:pool_enabled", now);
    return {
      emergencyDisabled: emergency,
      poolEnabled: !envPoolDisabled && poolFlag !== "false",
      globalDailyTokenLimit,
      globalDailyUsdCap,
    };
  }

  if (cachedRuntimeConfig && now - cachedRuntimeConfig.fetchedAt < CONFIG_CACHE_TTL_MS) {
    return cachedRuntimeConfig.value;
  }

  const [emergencyRaw, poolRaw] = (await redisCmd(
    ["MGET", "byo:config:emergency_disable", "byo:config:pool_enabled"],
    storeCfg.url,
    storeCfg.token
  )) as (string | null)[];

  const value: PoolRuntimeConfig = {
    emergencyDisabled: emergencyRaw === "true",
    poolEnabled: !envPoolDisabled && poolRaw !== "false",
    globalDailyTokenLimit,
    globalDailyUsdCap,
  };
  cachedRuntimeConfig = { value, fetchedAt: now };
  return value;
}

export async function checkGlobalBudget(
  options: PoolOptions = {}
): Promise<{ allowed: boolean; tokensUsed: number; estUsd: number }> {
  const now = options.now ?? Date.now();
  const tz = options.timezone || process.env.AI_QUOTA_TIMEZONE || DEFAULT_TIMEZONE;
  const dayKey = getDayKey(now, tz);
  const runtime = await getRuntimePoolConfig(options);
  const storeCfg = resolvePoolStore(options);

  const tokKey = `byo:global:daily:tokens:${dayKey}`;
  const usdKey = `byo:global:daily:est_usd_micros:${dayKey}`;

  let tokensUsed = 0;
  let estUsdMicros = 0;

  if (storeCfg.store === "redis") {
    const [t, u] = (await redisCmd(["MGET", tokKey, usdKey], storeCfg.url, storeCfg.token)) as (
      | string
      | null
    )[];
    tokensUsed = Number(t || 0);
    estUsdMicros = Number(u || 0);
  } else {
    tokensUsed = Number(memGet(tokKey, now) || 0);
    estUsdMicros = Number(memGet(usdKey, now) || 0);
  }

  const estUsd = estUsdMicros / 1_000_000;
  const allowed =
    tokensUsed < runtime.globalDailyTokenLimit && estUsd < runtime.globalDailyUsdCap;
  return { allowed, tokensUsed, estUsd };
}

export async function recordGlobalUsage(
  model: string,
  promptTokens: number,
  outputTokens: number,
  options: PoolOptions = {}
): Promise<void> {
  const total = Math.max(0, Math.floor(promptTokens + outputTokens));
  if (total <= 0) return;

  const now = options.now ?? Date.now();
  const tz = options.timezone || process.env.AI_QUOTA_TIMEZONE || DEFAULT_TIMEZONE;
  const dayKey = getDayKey(now, tz);
  const resetAt = getResetAt(now, tz);
  const ttl = Math.max(60, Math.ceil((resetAt - now) / 1000) + 3600);
  const estMicros = Math.max(
    1,
    Math.round(estimateGeminiCostUsd(model, promptTokens, outputTokens) * 1_000_000)
  );

  const tokKey = `byo:global:daily:tokens:${dayKey}`;
  const usdKey = `byo:global:daily:est_usd_micros:${dayKey}`;
  const storeCfg = resolvePoolStore(options);

  if (storeCfg.store === "redis") {
    await Promise.all([
      redisCmd(["INCRBY", tokKey, total], storeCfg.url, storeCfg.token),
      redisCmd(["EXPIRE", tokKey, ttl], storeCfg.url, storeCfg.token),
      redisCmd(["INCRBY", usdKey, estMicros], storeCfg.url, storeCfg.token),
      redisCmd(["EXPIRE", usdKey, ttl], storeCfg.url, storeCfg.token),
    ]);
    return;
  }

  memSet(tokKey, String(Number(memGet(tokKey, now) || 0) + total), ttl, now);
  memSet(usdKey, String(Number(memGet(usdKey, now) || 0) + estMicros), ttl, now);
}

/**
 * Return ordered eligible keys for this request, skipping keys/projects in
 * cooldown and prioritizing distinct GCP project groups on failover.
 */
export async function selectEligibleKeys(
  options: PoolOptions = {}
): Promise<PoolKeyEntry[]> {
  const now = options.now ?? Date.now();
  const keys = loadPoolKeys(options.keys);
  if (keys.length === 0) return [];

  const runtime = await getRuntimePoolConfig(options);
  if (runtime.emergencyDisabled) return [];

  if (!runtime.poolEnabled) {
    const legacy = keys.find((k) => k.id === "00") || keys[0];
    return legacy ? [legacy] : [];
  }

  const storeCfg = resolvePoolStore(options);
  const keyStateNames = keys.map((k) => `byo:pool:key:${k.id}:state`);
  const keyCoolNames = keys.map((k) => `byo:pool:key:${k.id}:cooldown_until`);
  const uniqueProjects = Array.from(
    new Set(keys.filter((k) => k.projectMapped).map((k) => k.projectId))
  );
  const projCoolNames = uniqueProjects.map((p) => `byo:pool:proj:${p}:cooldown_until`);

  let keyStates: (string | null)[] = [];
  let keyCools: (string | null)[] = [];
  let projCools: (string | null)[] = [];
  let cursor = 0;

  if (storeCfg.store === "redis") {
    const [states, cools, pCools, rr] = await Promise.all([
      redisCmd(["MGET", ...keyStateNames], storeCfg.url, storeCfg.token) as Promise<
        (string | null)[]
      >,
      redisCmd(["MGET", ...keyCoolNames], storeCfg.url, storeCfg.token) as Promise<
        (string | null)[]
      >,
      projCoolNames.length
        ? (redisCmd(["MGET", ...projCoolNames], storeCfg.url, storeCfg.token) as Promise<
            (string | null)[]
          >)
        : Promise.resolve([]),
      redisCmd(["INCR", "byo:pool:rr_cursor"], storeCfg.url, storeCfg.token),
    ]);
    keyStates = states;
    keyCools = cools;
    projCools = pCools;
    cursor = Math.max(0, Number(rr || 0));
  } else {
    keyStates = keyStateNames.map((n) => memGet(n, now));
    keyCools = keyCoolNames.map((n) => memGet(n, now));
    projCools = projCoolNames.map((n) => memGet(n, now));
    memCursor += 1;
    cursor = memCursor;
  }

  const blockedProjects = new Set<string>();
  uniqueProjects.forEach((p, idx) => {
    const until = Number(projCools[idx] || 0);
    if (until > now) blockedProjects.add(p);
  });

  const eligible: PoolKeyEntry[] = [];
  for (let offset = 0; offset < keys.length; offset += 1) {
    const idx = (cursor + offset) % keys.length;
    const entry = keys[idx];
    const state = keyStates[idx] as KeyHealthState | null;
    const coolUntil = Number(keyCools[idx] || 0);

    if (entry.projectMapped && blockedProjects.has(entry.projectId)) continue;
    if (state === "invalid" && coolUntil > now) continue;
    if (
      (state === "cooldown" || state === "exhausted_daily" || state === "billing_blocked") &&
      coolUntil > now
    ) {
      continue;
    }
    eligible.push(entry);
  }

  // Reorder so distinct project groups are tried first on failover.
  const seenProjects = new Set<string>();
  const primaryPass: PoolKeyEntry[] = [];
  const secondaryPass: PoolKeyEntry[] = [];
  for (const entry of eligible) {
    if (!seenProjects.has(entry.projectId)) {
      seenProjects.add(entry.projectId);
      primaryPass.push(entry);
    } else {
      secondaryPass.push(entry);
    }
  }
  return [...primaryPass, ...secondaryPass];
}

export async function markKeySuccess(
  entry: PoolKeyEntry,
  options: PoolOptions = {}
): Promise<void> {
  const storeCfg = resolvePoolStore(options);
  const stateKey = `byo:pool:key:${entry.id}:state`;
  const coolKey = `byo:pool:key:${entry.id}:cooldown_until`;
  const streakKey = `byo:pool:key:${entry.id}:err_streak`;

  if (storeCfg.store === "redis") {
    await redisCmd(["DEL", stateKey, coolKey, streakKey], storeCfg.url, storeCfg.token);
    return;
  }
  memStore.delete(stateKey);
  memStore.delete(coolKey);
  memStore.delete(streakKey);
}

export async function markKeyFailure(
  entry: PoolKeyEntry,
  errClass: GeminiErrorClass,
  options: PoolOptions = {}
): Promise<{ state: KeyHealthState; cooldownMs: number }> {
  const now = options.now ?? Date.now();
  const tz = options.timezone || process.env.AI_QUOTA_TIMEZONE || DEFAULT_TIMEZONE;
  const storeCfg = resolvePoolStore(options);

  const stateKey = `byo:pool:key:${entry.id}:state`;
  const coolKey = `byo:pool:key:${entry.id}:cooldown_until`;
  const streakKey = `byo:pool:key:${entry.id}:err_streak`;

  let streak = 1;
  if (storeCfg.store === "redis") {
    streak = Number(await redisCmd(["INCR", streakKey], storeCfg.url, storeCfg.token));
    await redisCmd(["EXPIRE", streakKey, 3600], storeCfg.url, storeCfg.token);
  } else {
    streak = Number(memGet(streakKey, now) || 0) + 1;
    memSet(streakKey, String(streak), 3600, now);
  }

  let state: KeyHealthState = "cooldown";
  let cooldownMs = 30_000;
  let blockProject = false;

  if (errClass === "key_invalid") {
    state = "invalid";
    cooldownMs = 24 * 3600 * 1000;
  } else if (errClass === "billing_disabled") {
    state = "billing_blocked";
    cooldownMs = 6 * 3600 * 1000;
    blockProject = entry.projectMapped;
  } else if (errClass === "rpd_exhausted") {
    state = "exhausted_daily";
    cooldownMs = Math.max(60_000, getResetAt(now, tz) - now);
    blockProject = entry.projectMapped;
  } else if (errClass === "rpm_tpm_limit") {
    state = "cooldown";
    cooldownMs = Math.min(300_000, 60_000 * Math.pow(2, Math.min(2, streak - 1)));
  } else {
    state = "cooldown";
    cooldownMs = Math.min(120_000, 30_000 * streak);
  }

  const until = now + cooldownMs;
  const ttl = Math.max(30, Math.ceil(cooldownMs / 1000) + 30);

  if (storeCfg.store === "redis") {
    const ops: Promise<unknown>[] = [
      redisCmd(["SET", stateKey, state, "EX", ttl], storeCfg.url, storeCfg.token),
      redisCmd(["SET", coolKey, String(until), "EX", ttl], storeCfg.url, storeCfg.token),
    ];
    if (blockProject) {
      const projCoolKey = `byo:pool:proj:${entry.projectId}:cooldown_until`;
      ops.push(redisCmd(["SET", projCoolKey, String(until), "EX", ttl], storeCfg.url, storeCfg.token));
    }
    await Promise.all(ops);
  } else {
    memSet(stateKey, state, ttl, now);
    memSet(coolKey, String(until), ttl, now);
    if (blockProject) {
      memSet(`byo:pool:proj:${entry.projectId}:cooldown_until`, String(until), ttl, now);
    }
  }

  return { state, cooldownMs };
}

export async function poolHealthSummary(options: PoolOptions = {}): Promise<PoolHealthSummary> {
  const keys = loadPoolKeys(options.keys);
  const storeCfg = resolvePoolStore(options);
  const runtime = await getRuntimePoolConfig(options);
  const eligible = await selectEligibleKeys(options);
  return {
    configured: keys.length,
    healthy: eligible.length,
    poolEnabled: runtime.poolEnabled,
    emergencyDisabled: runtime.emergencyDisabled,
    store: storeCfg.store,
  };
}

export function safePoolLogError(context: string, detail: string, keys: PoolKeyEntry[]): void {
  const redacted = redactSecrets(
    detail,
    keys.map((k) => k.apiKey)
  );
  console.error(context, redacted.slice(0, 300));
}
