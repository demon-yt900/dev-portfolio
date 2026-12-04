import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderMarkdown } from "../lib/markdown";

describe("safe markdown rendering", () => {
  it("escapes raw HTML", () => {
    const html = renderMarkdown('<script>alert("x")</script>');
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /&lt;script&gt;/);
  });

  it("rejects protocol-relative links", () => {
    const html = renderMarkdown("[click](//evil.example/path)");
    assert.doesNotMatch(html, /href="\/\/evil/);
    assert.match(html, /href="#"/);
  });

  it("rejects javascript: links", () => {
    const html = renderMarkdown("[click](javascript:alert(1))");
    assert.doesNotMatch(html, /javascript:/i);
    assert.match(html, /href="#"/);
  });

  it("allows https links with safe rel attributes", () => {
    const html = renderMarkdown("[site](https://example.com)");
    assert.match(html, /href="https:\/\/example.com"/);
    assert.match(html, /rel="noopener noreferrer"/);
  });

  it("renders headings, lists and code blocks", () => {
    const html = renderMarkdown("## Title\n\n- one\n- two\n\n`code`");
    assert.match(html, /<h2>Title<\/h2>/);
    assert.match(html, /<ul>/);
    assert.match(html, /<code>code<\/code>/);
  });
});
