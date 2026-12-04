/**
 * Fixed-window rate limiting shared by the public API routes.
 *
 * Uses Upstash Redis when configured, otherwise the same local file/memory
 * pattern as the AI quota. This replaces the per-process Maps that reset on
 * every serverless instance.
 */

import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { resolveRedisCredentials } from "./redis-credentials";

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfter: number;
};

export type RateLimitOptions = {
  now?: number;
  store?: "auto" | "redis" | "file" | "memory";
  filePath?: string;
};

type Bucket = { count: number; expiresAt: number };
type State = Record<string, Bucket>;

const memoryState: State = {};
let lock: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = lock.then(fn, fn);
  lock = run.catch(() => undefined);
  return run;
}

function hashed(identity: string): string {
  return createHash("sha256").update(identity || "unknown").digest("hex").slice(0, 24);
}

function resolveStore(options: RateLimitOptions) {
  const redis = resolveRedisCredentials();
  const url = redis?.url || "";
  const token = redis?.token || "";
  let store = options.store || (process.env.QUOTA_STORE as RateLimitOptions["store"] | undefined) || "auto";
  if (store === "auto") {
    if (redis) store = "redis";
    else if (process.env.VERCEL) store = "memory";
    else store = "file";
  }
  if (store === "redis" && !redis) {
    throw new Error(
      "Redis rate limiting requires UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN or KV_REST_API_URL/KV_REST_API_TOKEN."
    );
  }
  if (store === "file" && process.env.VERCEL) store = "memory";
  return {
    store: store as "redis" | "file" | "memory",
    filePath: options.filePath || process.env.RATE_LIMIT_FILE_PATH || path.join(process.cwd(), ".data", "rate-limit.json"),
    url,
    token,
  };
}

async function redis(args: string[], url: string, token: string): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(4_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Rate-limit store returned HTTP ${response.status}.`);
  const data = (await response.json()) as { result?: unknown; error?: string };
  if (data.error) throw new Error(data.error);
  return data.result;
}

const SCRIPT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return n
`;

export async function rateLimit(
  bucket: string,
  identity: string,
  limit: number,
  windowSeconds: number,
  options: RateLimitOptions = {}
): Promise<RateLimitResult> {
  const now = options.now ?? Date.now();
  const windowMs = windowSeconds * 1000;
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const resetAt = windowStart + windowMs;
  const key = `dev:rl:${bucket}:${windowStart}:${hashed(identity)}`;
  const config = resolveStore(options);

  if (config.store === "redis") {
    const count = Number(await redis(["EVAL", SCRIPT, "1", key, String(windowSeconds)], config.url, config.token));
    return {
      allowed: count <= limit,
      limit,
      remaining: Math.max(0, limit - count),
      resetAt,
      retryAfter: Math.max(1, Math.ceil((resetAt - now) / 1000)),
    };
  }

  return withLock(async () => {
    const isFile = config.store === "file";
    const state: State = isFile ? await read(config.filePath) : memoryState;
    for (const candidate of Object.keys(state)) {
      if (!state[candidate] || state[candidate].expiresAt <= now) delete state[candidate];
    }
    const current = state[key];
    const count = current ? current.count + 1 : 1;
    state[key] = { count, expiresAt: resetAt };
    if (isFile) await write(config.filePath, state);
    return {
      allowed: count <= limit,
      limit,
      remaining: Math.max(0, limit - count),
      resetAt,
      retryAfter: Math.max(1, Math.ceil((resetAt - now) / 1000)),
    };
  });
}

async function read(filePath: string): Promise<State> {
  try {
    const parsed = JSON.parse(await fs.readFile(filePath, "utf8")) as State;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function write(filePath: string, state: State): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(state), { mode: 0o600 });
  await fs.rename(tmp, filePath);
}
