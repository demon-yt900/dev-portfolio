import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  customerFromRecipient,
  decodeReplyToken,
  encodeReplyToken,
  extractReplyText,
  htmlToText,
  inboundReplyAddress,
} from "../lib/email-reply";

describe("email reply relay", () => {
  it("round-trips a customer email through a token", () => {
    const token = encodeReplyToken("customer@example.com");
    assert.ok(token);
    assert.equal(decodeReplyToken(token as string), "customer@example.com");
  });

  it("rejects invalid emails and very long tokens", () => {
    assert.equal(encodeReplyToken("not-an-email"), null);
    assert.equal(encodeReplyToken(`${"a".repeat(60)}@example.com`), null);
  });

  it("builds and parses the inbound reply address", () => {
    const previous = process.env.AI_INBOUND_ADDRESS;
    process.env.AI_INBOUND_ADDRESS = "lead@abc123.resend.app";
    const address = inboundReplyAddress("customer@example.com");
    assert.ok(address);
    assert.match(address as string, /^lead\+[A-Za-z0-9_-]+@abc123\.resend\.app$/);
    assert.equal(customerFromRecipient(address as string), "customer@example.com");
    assert.equal(customerFromRecipient("lead@other.resend.app"), null);
    if (previous === undefined) delete process.env.AI_INBOUND_ADDRESS;
    else process.env.AI_INBOUND_ADDRESS = previous;
  });

  it("strips quoted text from a Gmail reply", () => {
    const reply = [
      "Hi Rahul, thanks for reaching out. Let's discuss tomorrow.",
      "",
      "On Thu, Dec 4, 2026 at 3:02 PM Dev <dev@example.com> wrote:",
      "> New client lead",
      "> Email: customer@example.com",
    ].join("\n");
    assert.equal(
      extractReplyText(reply),
      "Hi Rahul, thanks for reaching out. Let's discuss tomorrow."
    );
  });

  it("converts HTML to text", () => {
    assert.equal(
      htmlToText("<p>Hello <strong>Dev</strong></p><p>Line 2</p>"),
      "Hello Dev\nLine 2"
    );
  });
});
