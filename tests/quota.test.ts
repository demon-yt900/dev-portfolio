import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import {
  consumeQuota,
  getDayKey,
  getQuota,
  getResetAt,
  hashIp,
  quotaMessage,
  quotaStoreInfo,
  refundQuota,
  resolveConfig,
} from "../lib/quota";
import { resolveRedisCredentials } from "../lib/redis-credentials";
import { clientIp } from "../lib/request-guard";

const base = {
  store: "memory" as const,
  visitorLimit: 5,
  ipLimit: 100,
  globalLimit: 100,
  timezone: "Asia/Kolkata",
};

const tmpFile = path.join(os.tmpdir(), `dev-portfolio-quota-test-${process.pid}.json`);
after(async () => {
  await fs.rm(tmpFile, { force: true });
});

describe("daily quota", () => {
  it("allows five questions and rejects the sixth", async () => {
    const visitor = `v-${Math.random()}`;
    const ip = "203.0.113.10";
    for (let index = 1; index <= 5; index += 1) {
      const result = await consumeQuota(visitor, ip, base);
      assert.equal(result.allowed, true);
      assert.equal(result.quota.used, index);
      assert.equal(result.quota.remaining, 5 - index);
    }
    const sixth = await consumeQuota(visitor, ip, base);
    assert.equal(sixth.allowed, false);
    assert.equal(sixth.reason, "visitor");
    assert.equal(sixth.quota.remaining, 0);
    assert.match(quotaMessage(5), /used all 5 free questions/i);
  });

  it("never exceeds the limit under concurrent requests", async () => {
    const visitor = `v-${Math.random()}`;
    const ip = "203.0.113.11";
    const results = await Promise.all(
      Array.from({ length: 12 }, () => consumeQuota(visitor, ip, base))
    );
    assert.equal(results.filter((result) => result.allowed).length, 5);
    assert.equal(results.filter((result) => !result.allowed).length, 7);
    const current = await getQuota(visitor, ip, base);
    assert.equal(current.quota.used, 5);
    assert.equal(current.quota.remaining, 0);
  });

  it("refunds a reservation after a provider failure", async () => {
    const visitor = `v-${Math.random()}`;
    const ip = "203.0.113.12";
    for (let index = 0; index < 5; index += 1) {
      await consumeQuota(visitor, ip, base);
    }
    await refundQuota(visitor, ip, base);
    const restored = await getQuota(visitor, ip, base);
    assert.equal(restored.quota.used, 4);
    assert.equal(restored.quota.remaining, 1);
    const again = await consumeQuota(visitor, ip, base);
    assert.equal(again.allowed, true);
  });

  it("resets on the next calendar day in Asia/Kolkata", async () => {
    const visitor = `v-${Math.random()}`;
    const ip = "203.0.113.13";
    const dayOne = Date.UTC(2026, 0, 15, 18, 30); // 2026-01-16 00:00 IST
    await consumeQuota(visitor, ip, { ...base, now: dayOne });
    const sameDay = await getQuota(visitor, ip, { ...base, now: dayOne + 60_000 });
    assert.equal(sameDay.quota.used, 1);
    const nextDay = await getQuota(visitor, ip, { ...base, now: dayOne + 86_400_000 });
    assert.equal(nextDay.quota.used, 0);
    assert.equal(nextDay.quota.remaining, 5);
  });

  it("enforces the per-IP secondary limit", async () => {
    const ip = "203.0.113.14";
    const first = await consumeQuota(`v-${Math.random()}`, ip, { ...base, ipLimit: 2 });
    const second = await consumeQuota(`v-${Math.random()}`, ip, { ...base, ipLimit: 2 });
    const third = await consumeQuota(`v-${Math.random()}`, ip, { ...base, ipLimit: 2 });
    assert.equal(first.allowed, true);
    assert.equal(second.allowed, true);
    assert.equal(third.allowed, false);
    assert.equal(third.reason, "ip");
  });

  it("enforces the global spending cap", async () => {
    const day = Date.UTC(2027, 5, 1, 12, 0); // isolated day key
    const first = await consumeQuota(`v-${Math.random()}`, "203.0.113.15", { ...base, globalLimit: 2, now: day });
    const second = await consumeQuota(`v-${Math.random()}`, "203.0.113.16", { ...base, globalLimit: 2, now: day });
    const third = await consumeQuota(`v-${Math.random()}`, "203.0.113.17", { ...base, globalLimit: 2, now: day });
    assert.equal(first.allowed, true);
    assert.equal(second.allowed, true);
    assert.equal(third.allowed, false);
    assert.equal(third.reason, "global");
  });

  it("persists to a file store across instances", async () => {
    const visitor = `v-${Math.random()}`;
    const ip = "203.0.113.18";
    const options = { ...base, store: "file" as const, filePath: tmpFile };
    await consumeQuota(visitor, ip, options);
    await consumeQuota(visitor, ip, options);
    const state = await fs.readFile(tmpFile, "utf8");
    assert.match(state, /dev:ai:q:/);
    const reloaded = await getQuota(visitor, ip, options);
    assert.equal(reloaded.quota.used, 2);
  });
});

describe("quota day and reset calculation", () => {
  it("uses the configured timezone for the day key", () => {
    assert.equal(getDayKey(Date.UTC(2026, 0, 15, 18, 29), "Asia/Kolkata"), "2026-01-15");
    assert.equal(getDayKey(Date.UTC(2026, 0, 15, 18, 31), "Asia/Kolkata"), "2026-01-16");
  });

  it("returns the next local midnight", () => {
    const now = Date.UTC(2026, 0, 15, 12, 0);
    assert.equal(getResetAt(now, "Asia/Kolkata"), Date.UTC(2026, 0, 15, 18, 30));
  });
});

describe("quota store configuration", () => {
  const envKeys = [
    "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN",
    "KV_REST_API_URL",
    "KV_REST_API_TOKEN",
    "REDIS_REST_URL",
    "REDIS_REST_TOKEN",
    "QUOTA_STORE",
    "VERCEL",
  ];
  const original = new Map<string, string | undefined>();

  before(() => {
    for (const key of envKeys) original.set(key, process.env[key]);
  });
  after(() => {
    for (const key of envKeys) {
      const value = original.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  function clearEnv() {
    for (const key of envKeys) delete process.env[key];
  }

  it("detects Vercel KV / Marketplace Upstash credentials", () => {
    clearEnv();
    process.env.KV_REST_API_URL = "https://kv.example";
    process.env.KV_REST_API_TOKEN = "token";
    const config = resolveConfig({ store: "auto" });
    assert.equal(config.store, "redis");
    assert.equal(config.redisProvider, "vercel-kv");
    assert.deepEqual(resolveRedisCredentials(), {
      url: "https://kv.example",
      token: "token",
      provider: "vercel-kv",
    });
  });

  it("prefers explicitly configured Upstash credentials", () => {
    clearEnv();
    process.env.UPSTASH_REDIS_REST_URL = "https://upstash.example";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";
    const config = resolveConfig({ store: "auto" });
    assert.equal(config.store, "redis");
    assert.equal(config.redisProvider, "upstash");
  });

  it("never uses a file store on Vercel", () => {
    clearEnv();
    process.env.VERCEL = "1";
    const config = resolveConfig({ store: "file" });
    assert.equal(config.store, "memory");
  });

  it("reports when the quota store is not shared", () => {
    clearEnv();
    process.env.VERCEL = "1";
    const info = quotaStoreInfo({ store: "memory" });
    assert.equal(info.shared, false);
    assert.match(info.warning || "", /per serverless instance/i);
  });

  it("reports a shared store without a warning", () => {
    clearEnv();
    process.env.UPSTASH_REDIS_REST_URL = "https://upstash.example";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";
    const info = quotaStoreInfo({ store: "redis" });
    assert.equal(info.shared, true);
    assert.equal(info.provider, "upstash");
    assert.equal(info.warning, null);
  });

  it("hashes IPs with a server secret instead of a reversible digest", () => {
    const a = hashIp("203.0.113.9", "secret-a");
    const b = hashIp("203.0.113.9", "secret-b");
    assert.equal(a.length, 24);
    assert.equal(a, hashIp("203.0.113.9", "secret-a"));
    assert.notEqual(a, b);
  });

  it("normalizes IPv4-mapped IPv6 and uppercase IPv6 in clientIp", () => {
    const mapped = new Request("https://example.com", {
      headers: { "x-vercel-forwarded-for": "::ffff:203.0.113.10" },
    });
    const plain = new Request("https://example.com", {
      headers: { "x-forwarded-for": "203.0.113.10, 10.0.0.1" },
    });
    const v6 = new Request("https://example.com", {
      headers: { "x-real-ip": "2001:DB8::1" },
    });
    assert.equal(clientIp(mapped), "203.0.113.10");
    assert.equal(clientIp(plain), "203.0.113.10");
    assert.equal(clientIp(v6), "2001:db8::1");
  });

  it("allows 50 questions for authenticated google users and 5 for anonymous visitors", async () => {
    const anon = `anon-${Math.random()}`;
    const auth = `google:user-${Math.random()}`;
    const ip = "203.0.113.88";
    const anonQuota = await getQuota(anon, ip, { store: "memory" });
    const authQuota = await getQuota(auth, ip, { store: "memory" });
    assert.equal(anonQuota.quota.limit, 5);
    assert.equal(authQuota.quota.limit, 50);
  });

  it("reports both non-shared store and high IP limit warnings together", () => {
    clearEnv();
    process.env.VERCEL = "1";
    const info = quotaStoreInfo({ store: "memory", visitorLimit: 20, ipLimit: 100 });
    assert.equal(info.shared, false);
    assert.match(info.warning || "", /per serverless instance/i);
    assert.match(info.warning || "", /per-IP limit \(100\)/i);
  });
});
