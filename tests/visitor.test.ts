import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  deriveSigningSecret,
  resolveVisitor,
  signVisitorId,
  verifyVisitorId,
} from "../lib/visitor";

const secret = "0123456789abcdef0123456789abcdef";

before(() => {
  process.env.AI_QUOTA_SECRET = secret;
});

describe("anonymous visitor identity", () => {
  it("signs and verifies a visitor id", () => {
    const id = "8f14e45f-ceea-467f-a1c2-6b7f3f3c1a11";
    const signed = signVisitorId(id, secret);
    assert.equal(verifyVisitorId(signed, secret), id);
  });

  it("rejects a tampered id or signature", () => {
    const id = "8f14e45f-ceea-467f-a1c2-6b7f3f3c1a11";
    const signed = signVisitorId(id, secret);
    const [rawId, mac] = signed.split(".");
    assert.equal(verifyVisitorId(`${rawId}x.${mac}`, secret), null);
    assert.equal(verifyVisitorId(`${rawId}.${"0".repeat(64)}`, secret), null);
    assert.equal(verifyVisitorId(`${rawId}.${mac}`, "f".repeat(32)), null);
  });

  it("creates a new identity and reuses a valid cookie", async () => {
    const first = await resolveVisitor(undefined);
    assert.equal(first.isNew, true);
    const second = await resolveVisitor(first.cookieValue);
    assert.equal(second.isNew, false);
    assert.equal(second.id, first.id);
  });

  it("issues a fresh identity when the cookie is missing or cleared", async () => {
    const first = await resolveVisitor(undefined);
    const second = await resolveVisitor(undefined);
    assert.equal(first.isNew, true);
    assert.equal(second.isNew, true);
    assert.notEqual(first.id, second.id);
  });

  it("issues a fresh identity for a tampered cookie", async () => {
    const first = await resolveVisitor(undefined);
    const replacement = first.cookieValue.startsWith("a") ? "b" : "a";
    const tampered = replacement + first.cookieValue.slice(1);
    const second = await resolveVisitor(tampered);
    assert.equal(second.isNew, true);
    assert.notEqual(second.id, first.id);
  });

  it("derives a stable fallback signing key from another server secret", () => {
    const first = deriveSigningSecret("gemini-server-key");
    const second = deriveSigningSecret("gemini-server-key");
    assert.match(first, /^[0-9a-f]{64}$/);
    assert.equal(first, second);
    assert.notEqual(first, deriveSigningSecret("another-server-key"));
  });
});
