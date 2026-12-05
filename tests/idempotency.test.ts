import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  acquireRequestLock,
  clearIdempotencyMemoryForTests,
  getIdempotencyRecord,
  MAX_STORED_RESPONSE_CHARS,
  releaseRequestLock,
  writeIdempotencyRecord,
} from "../lib/idempotency";
import { consumeQuota, getQuota, refundQuota } from "../lib/quota";

describe("durable idempotency, fencing, and atomic quota refund", () => {
  beforeEach(() => {
    clearIdempotencyMemoryForTests();
  });

  it("enforces atomic lock and fencing token ownership", async () => {
    const now = 1_700_000_000_000;
    const opts = { store: "memory" as const, now, lockTtlMs: 1_000 };

    const first = await acquireRequestLock("google:u1", "req-1", opts);
    assert.equal(first.acquired, true);

    // Concurrent request with same clientRequestId is blocked
    const concurrent = await acquireRequestLock("google:u1", "req-1", opts);
    assert.equal(concurrent.acquired, false);

    // Lock expires -> new worker acquires new ownerToken
    const later = { ...opts, now: now + 2_000 };
    const second = await acquireRequestLock("google:u1", "req-1", later);
    assert.equal(second.acquired, true);
    assert.notEqual(second.ownerToken, first.ownerToken);

    // Stale worker's fenced write MUST be rejected
    const staleWrite = await writeIdempotencyRecord(
      "google:u1",
      "req-1",
      first.ownerToken,
      {
        state: "failed",
        turnId: "t1",
        attemptId: "a1",
        quotaConsumed: true,
        quotaRefunded: true,
        updatedAt: later.now,
      },
      later
    );
    assert.equal(staleWrite, false);

    // Active worker's fenced write succeeds, bounds size, and redacts secrets
    const bigText = `AIzaSuperSecretKey1234567890 ${"x".repeat(MAX_STORED_RESPONSE_CHARS + 500)}`;
    const activeWrite = await writeIdempotencyRecord(
      "google:u1",
      "req-1",
      second.ownerToken,
      {
        state: "completed",
        turnId: "t1",
        attemptId: "a2",
        quotaConsumed: true,
        quotaRefunded: false,
        responseText: bigText,
        updatedAt: later.now,
      },
      later
    );
    assert.equal(activeWrite, true);

    const stored = await getIdempotencyRecord("google:u1", "req-1", later);
    assert.equal(stored?.state, "completed");
    assert.ok((stored?.responseText?.length || 0) <= MAX_STORED_RESPONSE_CHARS);
    assert.ok(!stored?.responseText?.includes("AIzaSuperSecretKey"));

    // Stale worker cannot release active worker's lock
    assert.equal(await releaseRequestLock("google:u1", "req-1", first.ownerToken, later), false);
    assert.equal(await releaseRequestLock("google:u1", "req-1", second.ownerToken, later), true);
  });

  it("prevents duplicate/concurrent quota refunds with requestId guard", async () => {
    const visitor = `google:refund-${Math.random()}`;
    const ip = "203.0.113.55";
    const reqId = `req-${Math.random()}`;
    const opts = { store: "memory" as const, visitorLimit: 50, ipLimit: 100, globalLimit: 1000, requestId: reqId };

    const c1 = await consumeQuota(visitor, ip, opts);
    assert.equal(c1.allowed, true);
    assert.equal(c1.quota.used, 1);

    // Concurrent refunds for the same requestId: only ONE succeeds
    const [r1, r2] = await Promise.all([
      refundQuota(visitor, ip, opts),
      refundQuota(visitor, ip, opts),
    ]);
    assert.equal([r1, r2].filter(Boolean).length, 1);

    const after = await getQuota(visitor, ip, opts);
    assert.equal(after.quota.used, 0);
    assert.equal(after.quota.remaining, 50);
  });
});
