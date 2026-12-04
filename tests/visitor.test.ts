import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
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
});
