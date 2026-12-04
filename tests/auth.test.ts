import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  quotaIdentity,
  signAuthSession,
  verifyAuthSession,
  type AuthUser,
} from "../lib/auth";

const secret = "0123456789abcdef0123456789abcdef";
const sampleUser: AuthUser = {
  sub: "109876543210987654321",
  email: "visitor@example.com",
  name: "Test Visitor",
  picture: "https://example.com/avatar.png",
};

describe("Google auth session", () => {
  it("signs and verifies a valid session token", () => {
    const now = 1_700_000_000_000;
    const token = signAuthSession(sampleUser, secret, now);
    const verified = verifyAuthSession(token, secret, now + 1000);
    assert.deepEqual(verified, sampleUser);
  });

  it("rejects tampered tokens or wrong secrets", () => {
    const now = 1_700_000_000_000;
    const token = signAuthSession(sampleUser, secret, now);
    const [encoded, mac] = token.split(".");
    assert.equal(verifyAuthSession(`${encoded}x.${mac}`, secret, now), null);
    assert.equal(verifyAuthSession(`${encoded}.${"0".repeat(64)}`, secret, now), null);
    assert.equal(verifyAuthSession(token, "f".repeat(32), now), null);
  });

  it("rejects expired session tokens", () => {
    const now = 1_700_000_000_000;
    const token = signAuthSession(sampleUser, secret, now);
    assert.equal(verifyAuthSession(token, secret, now + 31 * 86_400_000), null);
  });

  it("keys quota by Google sub when signed in and falls back to visitorId", () => {
    assert.equal(quotaIdentity("vis-123", sampleUser), "google:109876543210987654321");
    assert.equal(quotaIdentity("vis-123", null), "vis-123");
  });
});
