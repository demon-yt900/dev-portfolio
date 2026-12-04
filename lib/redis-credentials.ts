/**
 * Shared Redis (Upstash / Vercel KV) REST credentials.
 *
 * Vercel's Upstash integration has used two different environment variable
 * names over time: `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` and
 * `KV_REST_API_URL` / `KV_REST_API_TOKEN`. Reading only the first pair makes a
 * provisioned store look absent and silently falls back to per-instance
 * memory, which breaks the daily quota across serverless instances.
 *
 * This module is intentionally dependency-free so both the quota and the
 * rate-limit code paths resolve the same store.
 */

export type RedisProvider = "upstash" | "vercel-kv" | "redis";

export type RedisCredentials = {
  url: string;
  token: string;
  provider: RedisProvider;
};

const PAIRS: Array<{
  url: string;
  token: string;
  provider: RedisProvider;
}> = [
  {
    url: "UPSTASH_REDIS_REST_URL",
    token: "UPSTASH_REDIS_REST_TOKEN",
    provider: "upstash",
  },
  {
    // Vercel KV / Vercel Marketplace Upstash integration.
    url: "KV_REST_API_URL",
    token: "KV_REST_API_TOKEN",
    provider: "vercel-kv",
  },
  {
    // Generic REST-compatible Redis providers.
    url: "REDIS_REST_URL",
    token: "REDIS_REST_TOKEN",
    provider: "redis",
  },
];

export function resolveRedisCredentials(): RedisCredentials | null {
  for (const pair of PAIRS) {
    const url = process.env[pair.url]?.trim();
    const token = process.env[pair.token]?.trim();
    if (url && token) return { url, token, provider: pair.provider };
  }
  return null;
}
