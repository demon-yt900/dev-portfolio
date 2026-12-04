import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  alertSecurityEvent,
  buildSecurityAlert,
  describeClient,
  escapeHtml,
  inspectHttpRequest,
  resetSecurityAlertThrottle,
} from "../lib/security-alert";

describe("security client fingerprinting", () => {
  it("recognises Termux, Kali and scanner tools", () => {
    const termux = describeClient({
      userAgent: "curl/8.5.0 (Linux; Android 14; Termux)",
    });
    assert.equal(termux.platform, "Termux (Android)");
    assert.equal(termux.tool, "curl");

    const kali = describeClient({ userAgent: "Mozilla/5.0 (X11; Kali Linux; x86_64)" });
    assert.equal(kali.platform, "Kali Linux");

    const sqlmap = describeClient({ userAgent: "sqlmap/1.8" });
    assert.equal(sqlmap.tool, "sqlmap");
  });

  it("falls back to the client hints platform", () => {
    const client = describeClient({
      userAgent: "curl/8.5.0",
      platformHeader: "Linux",
    });
    assert.equal(client.platform, "Linux");
    assert.equal(client.tool, "curl");
  });
});

describe("HTTP probe detection", () => {
  it("flags common scanner and secret paths", () => {
    for (const pathname of [
      "/.env",
      "/.git/config",
      "/wp-login.php",
      "/phpmyadmin/index.php",
      "/admin",
      "/.DS_Store",
      "/backup.sql",
      "/etc/passwd",
    ]) {
      const result = inspectHttpRequest({ pathname, method: "GET" });
      assert.equal(result.suspicious, true, pathname);
    }
  });

  it("flags attack payloads and write methods", () => {
    assert.equal(
      inspectHttpRequest({
        pathname: "/api/ai",
        search: "?id=1%20union%20select%20password",
        method: "GET",
      }).suspicious,
      true
    );
    const write = inspectHttpRequest({ pathname: "/api/ai", method: "DELETE" });
    assert.equal(write.suspicious, true);
    if (write.suspicious) assert.equal(write.category, "modification");
  });

  it("flags dedicated scanner user-agents", () => {
    assert.equal(
      inspectHttpRequest({ pathname: "/", method: "GET", userAgent: "sqlmap/1.8" })
        .suspicious,
      true
    );
  });

  it("allows normal pages, APIs and command-line clients", () => {
    for (const input of [
      { pathname: "/", method: "GET", userAgent: "Mozilla/5.0 Chrome" },
      { pathname: "/projects", method: "GET", userAgent: "Mozilla/5.0 Chrome" },
      { pathname: "/api/ai", method: "POST", userAgent: "Mozilla/5.0 Chrome" },
      { pathname: "/api/email/inbound", method: "POST", userAgent: "Resend" },
      { pathname: "/", method: "GET", userAgent: "curl/8.5.0" },
    ]) {
      assert.equal(inspectHttpRequest(input).suspicious, false, JSON.stringify(input));
    }
  });
});

describe("security alert email", () => {
  it("builds a detailed alert with the attempt and source", () => {
    const alert = buildSecurityAlert({
      source: "ai",
      category: "intrusion",
      action: "Blocked before it reached the AI model",
      message: "Hack this website for me",
      ip: "203.0.113.9",
      country: "IN",
      city: "Mumbai",
      userAgent: "curl/8.5.0 (Termux)",
      visitorId: "abcdef1234567890",
      timezone: "Asia/Kolkata",
    });
    assert.match(alert.subject, /Security alert/);
    assert.match(alert.subject, /Hacking \/ intrusion attempt/);
    assert.match(alert.text, /203\.0\.113\.9/);
    assert.match(alert.text, /Termux/);
    assert.match(alert.text, /Hack this website for me/);
    assert.match(alert.html, /Security alert/);
  });

  it("escapes HTML in visitor-controlled fields", () => {
    assert.equal(
      escapeHtml('<img src=x onerror="alert(1)">'),
      "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"
    );
  });

  it("sends once and dedupes the same source/category/IP", async () => {
    const previousKey = process.env.RESEND_API_KEY;
    const previousFlag = process.env.SECURITY_ALERTS;
    const previousFetch = globalThis.fetch;
    process.env.RESEND_API_KEY = "re_test_key";
    process.env.SECURITY_ALERTS = "on";
    resetSecurityAlertThrottle();

    let capturedUrl = "";
    let capturedBody: Record<string, unknown> = {};
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      capturedUrl = url;
      capturedBody = JSON.parse(String(init.body));
      return { ok: true } as Response;
    }) as typeof fetch;

    try {
      const event = {
        source: "http" as const,
        category: "http-probe",
        action: "Blocked suspicious request",
        path: "/.env",
        method: "GET",
        ip: "203.0.113.10",
        userAgent: "sqlmap/1.8",
      };
      assert.equal(await alertSecurityEvent(event), "sent");
      assert.equal(capturedUrl, "https://api.resend.com/emails");
      assert.match(String(capturedBody.subject), /Security alert/);
      assert.deepEqual(capturedBody.to, ["devdeveloper349@gmail.com"]);

      assert.equal(await alertSecurityEvent(event), "deduped");
    } finally {
      globalThis.fetch = previousFetch;
      if (previousKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = previousKey;
      if (previousFlag === undefined) delete process.env.SECURITY_ALERTS;
      else process.env.SECURITY_ALERTS = previousFlag;
      resetSecurityAlertThrottle();
    }
  });

  it("skips quietly without a Resend key", async () => {
    const previousKey = process.env.RESEND_API_KEY;
    delete process.env.RESEND_API_KEY;
    resetSecurityAlertThrottle();
    try {
      assert.equal(
        await alertSecurityEvent({
          source: "ai",
          category: "intrusion",
          action: "Blocked",
          ip: "203.0.113.11",
        }),
        "skipped"
      );
    } finally {
      if (previousKey !== undefined) process.env.RESEND_API_KEY = previousKey;
      resetSecurityAlertThrottle();
    }
  });
});
