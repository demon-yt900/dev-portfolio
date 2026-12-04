import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { blockedHostname, isPrivateIp, validateUrl } from "../lib/ssrf";

describe("SSRF guard", () => {
  it("blocks private IPv4 ranges", () => {
    for (const ip of [
      "0.0.0.0",
      "10.1.2.3",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "100.64.0.1",
      "198.18.0.1",
      "192.0.0.1",
      "192.88.99.1",
      "198.51.100.1",
      "203.0.113.1",
      "224.0.0.1",
    ]) {
      assert.equal(isPrivateIp(ip), true, `${ip} should be blocked`);
    }
  });

  it("allows public IPv4 addresses", () => {
    assert.equal(isPrivateIp("8.8.8.8"), false);
    assert.equal(isPrivateIp("1.1.1.1"), false);
    assert.equal(isPrivateIp("203.0.114.1"), false);
  });

  it("blocks IPv6 private and transition ranges", () => {
    for (const ip of [
      "::1",
      "::",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "ff02::1",
      "2001:db8::1",
      "2001:0::1",
      "2002:7f00:1::",
      "64:ff9b::7f00:1",
      "100::1",
      "::ffff:127.0.0.1",
      "::ffff:10.0.0.1",
      "::ffff:7f00:1",
      "::7f00:1",
      "::ffff:c0a8:101",
      "::ffff:a00:1",
    ]) {
      assert.equal(isPrivateIp(ip), true, `${ip} should be blocked`);
    }
  });

  it("allows public IPv6 addresses", () => {
    assert.equal(isPrivateIp("2606:4700:4700::1111"), false);
    assert.equal(isPrivateIp("2001:4860:4860::8888"), false);
    assert.equal(isPrivateIp("::ffff:808:808"), false); // 8.8.8.8
  });

  it("blocks internal hostnames and credentials", () => {
    assert.equal(blockedHostname("localhost"), true);
    assert.equal(blockedHostname("metadata.google.internal"), true);
    assert.equal(blockedHostname("app.local"), true);
    assert.equal(blockedHostname("example.com"), false);
    assert.throws(() => validateUrl("http://localhost:3000"), /blocked/i);
    assert.throws(() => validateUrl("http://127.0.0.1"), /blocked/i);
    assert.throws(() => validateUrl("http://[::1]"), /blocked/i);
    assert.throws(() => validateUrl("http://[::ffff:7f00:1]"), /blocked/i);
    assert.throws(() => validateUrl("ftp://example.com"), /http/i);
    assert.throws(() => validateUrl("https://user:pass@example.com"), /credentials/i);
  });

  it("accepts a normal public URL", () => {
    assert.equal(validateUrl("https://api.github.com/repos/x/y").hostname, "api.github.com");
  });
});
