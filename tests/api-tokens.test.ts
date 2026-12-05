import assert from "node:assert/strict";
import test from "node:test";
import {
  ApiTokenError,
  ApiTokenManager,
  hashApiToken,
  redactApiTokens,
  verifyApiTokenHash,
} from "../lib/api-tokens";

test("Phase P0 API Tokens: generates byo_ token, stores SHA-256 hash only, and reveals plaintext once", async () => {
  const mgr = new ApiTokenManager();
  const created = await mgr.createToken({
    userId: "alice",
    name: "Prod App",
    description: "Main integration",
    scopes: ["ai:read", "ai:write"],
  });

  assert.ok(created.plaintextToken.startsWith("byo_"));
  assert.equal("tokenHash" in created.token, false);

  const stored = await mgr.store.getById(created.token.id);
  assert.ok(stored);
  assert.equal(stored.tokenHash, hashApiToken(created.plaintextToken));
  assert.notEqual(stored.tokenHash, created.plaintextToken);
  assert.equal(
    verifyApiTokenHash(created.plaintextToken, stored.tokenHash),
    true
  );

  // Listing tokens never returns plaintext or hash
  const listed = await mgr.listTokens("alice");
  assert.equal(listed.length, 1);
  assert.equal("tokenHash" in listed[0], false);
  assert.equal("plaintextToken" in listed[0], false);
});

test("Phase P0 API Tokens: enforces expiry, revocation, regeneration, and cross-user isolation", async () => {
  const mgr = new ApiTokenManager();
  const now = 1_700_000_000_000;

  const created = await mgr.createToken({
    userId: "alice",
    name: "Expiring Token",
    scopes: ["ai:read"],
    ttlDays: 1,
    now,
  });

  // Cross-user revoke/regenerate denied
  await assert.rejects(
    () => mgr.revokeToken("bob", created.token.id),
    (err: unknown) => err instanceof ApiTokenError && err.code === "FORBIDDEN"
  );
  await assert.rejects(
    () => mgr.regenerateToken("bob", created.token.id),
    (err: unknown) => err instanceof ApiTokenError && err.code === "FORBIDDEN"
  );

  // Expired token rejected
  await assert.rejects(
    () =>
      mgr.authenticateBearerToken({
        authorizationHeader: `Bearer ${created.plaintextToken}`,
        requiredScope: "ai:read",
        endpoint: "/api/v1/ai/info",
        now: now + 2 * 24 * 60 * 60 * 1000,
      }),
    (err: unknown) => err instanceof ApiTokenError && err.code === "EXPIRED"
  );

  // Regenerate revokes old token and issues a new one
  const regen = await mgr.regenerateToken("alice", created.token.id, now + 1000);
  assert.notEqual(regen.plaintextToken, created.plaintextToken);

  await assert.rejects(
    () =>
      mgr.authenticateBearerToken({
        authorizationHeader: `Bearer ${created.plaintextToken}`,
        requiredScope: "ai:read",
        endpoint: "/api/v1/ai/info",
        now: now + 2000,
      }),
    (err: unknown) => err instanceof ApiTokenError && err.code === "REVOKED"
  );

  // New token works
  const auth = await mgr.authenticateBearerToken({
    authorizationHeader: `Bearer ${regen.plaintextToken}`,
    requiredScope: "ai:read",
    endpoint: "/api/v1/ai/info",
    now: now + 2000,
  });
  assert.equal(auth.userId, "alice");
});

test("Phase P0 API Tokens: enforces least-privilege scopes, per-token rate limits, and redaction", async () => {
  const mgr = new ApiTokenManager();
  const created = await mgr.createToken({
    userId: "alice",
    name: "Read-Only AI",
    scopes: ["ai:read"],
    rateLimitPerMin: 2,
  });

  // Scope enforcement: ai:read allowed, dev:read & hosting:write denied
  const ok = await mgr.authenticateBearerToken({
    authorizationHeader: `Bearer ${created.plaintextToken}`,
    requiredScope: "ai:read",
    endpoint: "/api/v1/ai/info",
  });
  assert.equal(ok.token.requestCount, 1);

  await assert.rejects(
    () =>
      mgr.authenticateBearerToken({
        authorizationHeader: `Bearer ${created.plaintextToken}`,
        requiredScope: "dev:read",
        endpoint: "/api/v1/dev/info",
      }),
    (err: unknown) => err instanceof ApiTokenError && err.code === "FORBIDDEN"
  );

  // Second allowed request succeeds, third hits per-token rate limit (2/min)
  await mgr.authenticateBearerToken({
    authorizationHeader: `Bearer ${created.plaintextToken}`,
    requiredScope: "ai:read",
    endpoint: "/api/v1/ai/info",
  });
  await assert.rejects(
    () =>
      mgr.authenticateBearerToken({
        authorizationHeader: `Bearer ${created.plaintextToken}`,
        requiredScope: "ai:read",
        endpoint: "/api/v1/ai/info",
      }),
    (err: unknown) =>
      err instanceof ApiTokenError && err.code === "RATE_LIMITED"
  );

  const analytics = await mgr.getAnalytics("alice");
  assert.equal(analytics.totalRequests, 2);
  assert.ok(analytics.recentLogs.length >= 4);
  assert.ok(analytics.recentAuditEvents.length >= 3);

  // Secret redaction
  const redacted = redactApiTokens(
    `Auth failed for token ${created.plaintextToken}`
  );
  assert.equal(redacted.includes(created.plaintextToken), false);
  assert.ok(redacted.includes("byo_[REDACTED]"));
});
