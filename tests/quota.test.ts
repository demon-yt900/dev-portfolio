import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { after, describe, it } from "node:test";
import {
  consumeQuota,
  getDayKey,
  getQuota,
  getResetAt,
  quotaMessage,
  refundQuota,
} from "../lib/quota";

const base = {
  store: "memory" as const,
  visitorLimit: 5,
  ipLimit: 100,
  globalLimit: 100,
  timezone: "Asia/Kolkata",
};

const tmpFile = path.join("/tmp/opencode", `quota-test-${process.pid}.json`);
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
