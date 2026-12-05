import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import {
  ApiTokenManager,
  authenticateApiTokenRequest,
} from "../lib/api-tokens";
import { isDevEngineEnabled } from "../lib/dev-engine/feature-flag";
import { isHostingEngineEnabled } from "../lib/hosting/feature-flag";

test("Phase P0 Route Integration: Bearer middleware authenticates NextRequest, enforces scopes & rate limits", async () => {
  const mgr = new ApiTokenManager();
  const created = await mgr.createToken({
    userId: "alice-sub",
    name: "Integration Token",
    scopes: ["ai:read"],
    rateLimitPerMin: 5,
  });

  // Missing Authorization header -> 401
  const reqNoAuth = new NextRequest("https://dev91-byoai.vercel.app/api/v1/ai/info");
  const resNoAuth = await authenticateApiTokenRequest(reqNoAuth, "ai:read", mgr);
  assert.equal(resNoAuth.ok, false);
  if (!resNoAuth.ok) {
    assert.equal(resNoAuth.response.status, 401);
  }

  // Wrong scope -> 403
  const reqWrongScope = new NextRequest(
    "https://dev91-byoai.vercel.app/api/v1/dev/info",
    {
      headers: { Authorization: `Bearer ${created.plaintextToken}` },
    }
  );
  const resWrongScope = await authenticateApiTokenRequest(
    reqWrongScope,
    "dev:read",
    mgr
  );
  assert.equal(resWrongScope.ok, false);
  if (!resWrongScope.ok) {
    assert.equal(resWrongScope.response.status, 403);
  }

  // Valid Bearer token + scope -> ok + rate limit headers
  const reqValid = new NextRequest(
    "https://dev91-byoai.vercel.app/api/v1/ai/info",
    {
      headers: { Authorization: `Bearer ${created.plaintextToken}` },
    }
  );
  const resValid = await authenticateApiTokenRequest(reqValid, "ai:read", mgr);
  assert.equal(resValid.ok, true);
  if (resValid.ok) {
    assert.equal(resValid.userId, "alice-sub");
    assert.equal(resValid.rateLimitHeaders["X-RateLimit-Limit"], "5");
    assert.equal(resValid.rateLimitHeaders["X-RateLimit-Remaining"], "4");
  }
});

test("Phase P0 Route Integration: DEV_ENGINE_ENABLED and HOSTING_ENGINE_ENABLED remain false by default", () => {
  assert.equal(isDevEngineEnabled({}), false);
  assert.equal(isHostingEngineEnabled({}), false);
});
