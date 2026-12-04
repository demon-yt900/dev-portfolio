/**
 * Security alerting for the portfolio.
 *
 * Two sources feed this module:
 * - the AI guard, when a visitor tries prompt injection, hacking or secret
 *   extraction in chat;
 * - middleware, when a scanner or attacker probes the site (`.env`, `.git`,
 *   WordPress paths, SQL injection payloads, PUT/DELETE requests, etc.).
 *
 * Alerts go to Dev by email (the same inbox used for leads). Everything here is
 * edge-safe: it only uses fetch, Map, Date and Intl, never Node APIs.
 */

export type SecurityEvent = {
  source: "ai" | "http";
  category: string;
  action: string;
  message?: string;
  method?: string;
  path?: string;
  query?: string;
  ip?: string;
  country?: string;
  city?: string;
  userAgent?: string;
  platformHeader?: string;
  referer?: string;
  visitorId?: string;
  timezone?: string;
};

export type SecurityAlertResult = "sent" | "skipped" | "deduped" | "failed";

const ALERT_WINDOW_MS = 10 * 60 * 1000;
const GLOBAL_WINDOW_MS = 60 * 60 * 1000;
const GLOBAL_MAX_PER_WINDOW = 8;

const lastByKey = new Map<string, number>();
let globalWindowStart = 0;
let globalCount = 0;

function alertsEnabled(): boolean {
  return (process.env.SECURITY_ALERTS || "on").toLowerCase() !== "off";
}

/** Avoid flooding Dev's inbox when an attacker retries the same thing. */
function shouldSend(key: string, now: number): boolean {
  if (now - globalWindowStart > GLOBAL_WINDOW_MS) {
    globalWindowStart = now;
    globalCount = 0;
  }
  if (globalCount >= GLOBAL_MAX_PER_WINDOW) return false;

  const last = lastByKey.get(key) || 0;
  if (now - last < ALERT_WINDOW_MS) return false;

  lastByKey.set(key, now);
  globalCount += 1;

  // Keep the in-memory map bounded on long-lived instances.
  if (lastByKey.size > 500) {
    for (const [entry, at] of lastByKey) {
      if (now - at > ALERT_WINDOW_MS) lastByKey.delete(entry);
    }
  }
  return true;
}

function cleanText(value: string | undefined, max: number): string {
  if (!value) return "";
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim()
    .slice(0, max);
}

function cleanLine(value: string | undefined, max = 300): string {
  return cleanText(value, max).replace(/\n+/g, " ");
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const TOOLS: [RegExp, string][] = [
  [/sqlmap/i, "sqlmap"],
  [/nmap/i, "nmap"],
  [/nikto/i, "Nikto"],
  [/masscan/i, "masscan"],
  [/nuclei/i, "Nuclei"],
  [/gobuster/i, "gobuster"],
  [/dirbuster/i, "DirBuster"],
  [/wpscan/i, "WPScan"],
  [/hydra/i, "Hydra"],
  [/metasploit|msfconsole/i, "Metasploit"],
  [/zgrab/i, "zgrab"],
  [/censys/i, "Censys"],
  [/acunetix/i, "Acunetix"],
  [/nessus/i, "Nessus"],
  [/openvas/i, "OpenVAS"],
  [/qualys/i, "Qualys"],
  [/burp|burpcollaborator/i, "Burp Suite"],
  [/owasp zap|zaproxy/i, "OWASP ZAP"],
  [/curl/i, "curl"],
  [/wget/i, "wget"],
  [/python-requests|python-urllib|aiohttp|httpx/i, "Python script"],
  [/go-http-client/i, "Go script"],
  [/okhttp|java\//i, "Java client"],
  [/node-fetch|undici|axios/i, "Node.js script"],
];

/** Best-effort client description from headers, since Vercel has no raw TCP. */
export function describeClient(input: {
  userAgent?: string;
  platformHeader?: string;
}): { platform: string; tool: string } {
  const ua = input.userAgent || "";
  const platformHeader = input.platformHeader || "";
  const tool = TOOLS.find(([pattern]) => pattern.test(ua))?.[1] || "Unknown client";

  const rawPlatform = /termux/i.test(ua)
    ? "Termux (Android)"
    : /kali/i.test(ua)
      ? "Kali Linux"
      : /android/i.test(ua) || /android/i.test(platformHeader)
        ? "Android"
        : /iphone|ipad|ipod|ios/i.test(ua)
          ? "iOS"
          : /windows/i.test(ua) || /windows/i.test(platformHeader)
            ? "Windows"
            : /macintosh|mac os x/i.test(ua) || /macos|mac os/i.test(platformHeader)
              ? "macOS"
              : /linux/i.test(ua) || /linux/i.test(platformHeader)
                ? "Linux"
                : "Unknown";

  // HTTP does not expose the OS. Say so honestly instead of guessing.
  const platform =
    rawPlatform !== "Unknown"
      ? rawPlatform
      : tool !== "Unknown client"
        ? "Not disclosed by client"
        : "Unknown";

  return { platform, tool };
}

const COUNTRY_NAMES: Record<string, string> = {
  IN: "India",
  US: "United States",
  GB: "United Kingdom",
  CA: "Canada",
  AU: "Australia",
  DE: "Germany",
  FR: "France",
  NL: "Netherlands",
  SG: "Singapore",
  AE: "United Arab Emirates",
  PK: "Pakistan",
  BD: "Bangladesh",
  NP: "Nepal",
  LK: "Sri Lanka",
  RU: "Russia",
  CN: "China",
  BR: "Brazil",
  JP: "Japan",
  KR: "South Korea",
};

/** Turn an ISO country code into a readable name when known. */
export function countryLabel(code?: string): string {
  if (!code) return "unknown";
  const upper = code.trim().toUpperCase();
  return COUNTRY_NAMES[upper] || upper;
}

const SENSITIVE_PATHS: RegExp[] = [
  /\/\.env(?:\.|$|\/)/i,
  /\/\.git(?:\/|$)/i,
  /\/\.svn(?:\/|$)/i,
  /\/\.aws(?:\/|$)/i,
  /\/\.ssh(?:\/|$)/i,
  /\/\.ds_store$/i,
  /\/(?:wp-admin|wp-login\.php|xmlrpc\.php|wp-config\.php)/i,
  /\/(?:phpmyadmin|pma|adminer)(?:\/|\.php|$)/i,
  /\/(?:admin|administrator|admin-panel)(?:\/|$)/i,
  /\/(?:server-status|actuator|jmx-console|manager\/html)(?:\/|$)/i,
  /\/(?:cgi-bin|shell\.php|eval-stdin\.php)(?:\/|$)/i,
  /\/(?:backup|db|dump)\.(?:sql|zip|tar|gz|bak)$/i,
  /\.(?:php|asp|aspx|jsp|cgi)$/i,
  /\/vendor\/phpunit(?:\/|$)/i,
  /\/(?:solr|console)(?:\/|$)/i,
  /(?:\.\.\/|%2e%2e%2f|%2e%2e\/)/i,
];

const ATTACK_PAYLOADS: RegExp[] = [
  /\bunion\s+select\b/i,
  /\bor\s+1\s*=\s*1\b/i,
  /\bsleep\s*\(/i,
  /\bbenchmark\s*\(/i,
  /\binformation_schema\b/i,
  /@@version/i,
  /\bxp_cmdshell\b/i,
  /<\s*script/i,
  /\bjavascript\s*:/i,
  /\bonerror\s*=/i,
  /(?:;|\||%3b|%7c)\s*(?:cat|whoami|id|uname|wget|curl|bash|sh)\b/i,
  /\/(?:etc\/passwd|etc\/shadow|proc\/self)/i,
];

const SCANNER_UA =
  /sqlmap|nmap|nikto|masscan|nuclei|gobuster|dirbuster|wpscan|hydra|metasploit|msfconsole|zgrab|censys|acunetix|nessus|openvas|qualys|burp|zaproxy/i;

export type HttpInspection =
  | { suspicious: false }
  | { suspicious: true; category: "http-probe" | "modification"; reason: string };

/**
 * Decide whether an HTTP request looks like probing or an unauthorised write.
 * Legitimate browser traffic, API calls and search crawlers pass through.
 */
export function inspectHttpRequest(input: {
  pathname: string;
  search?: string;
  method?: string;
  userAgent?: string;
}): HttpInspection {
  const path = input.pathname || "/";
  const search = input.search || "";
  const method = (input.method || "GET").toUpperCase();
  const ua = input.userAgent || "";

  if (["PUT", "PATCH", "DELETE", "TRACE", "CONNECT"].includes(method)) {
    return { suspicious: true, category: "modification", reason: `${method} request` };
  }
  if (SCANNER_UA.test(ua)) {
    return { suspicious: true, category: "http-probe", reason: "Scanner user-agent" };
  }
  if (SENSITIVE_PATHS.some((pattern) => pattern.test(path))) {
    return { suspicious: true, category: "http-probe", reason: "Sensitive path probe" };
  }
  const rawPayload = `${path}?${search}`;
  let decodedPayload = rawPayload;
  try {
    decodedPayload = decodeURIComponent(rawPayload).replace(/\+/g, " ");
  } catch {
    // Keep the raw value when the request contains malformed encoding.
  }
  if (
    ATTACK_PAYLOADS.some(
      (pattern) => pattern.test(rawPayload) || pattern.test(decodedPayload)
    )
  ) {
    return { suspicious: true, category: "http-probe", reason: "Attack payload in URL" };
  }
  return { suspicious: false };
}

const CATEGORY_LABELS: Record<string, string> = {
  "prompt-injection": "Prompt injection attempt",
  "secret-extraction": "Secret / API-key extraction attempt",
  intrusion: "Hacking / intrusion attempt",
  "injection-payload": "Malicious payload in chat",
  "data-exfiltration": "Data exfiltration attempt",
  "http-probe": "Scanner / suspicious request",
  modification: "Unauthorised modification attempt",
  csrf: "Cross-site request forgery attempt",
};

function labelFor(category: string): string {
  return CATEGORY_LABELS[category] || category;
}

function formatTime(timezone?: string): string {
  const date = new Date();
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: timezone || "Asia/Kolkata",
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function buildSecurityAlert(event: SecurityEvent): {
  subject: string;
  text: string;
  html: string;
} {
  const client = describeClient({
    userAgent: event.userAgent,
    platformHeader: event.platformHeader,
  });
  const category = labelFor(event.category);
  const subject = `🚨 Security alert — ${category} (${client.platform})`;

  const lines: string[] = [
    "Hello Dev,",
    "",
    "A suspicious attempt was blocked on your portfolio.",
    "",
    "WHAT HAPPENED",
    `Category: ${category}`,
    `Action: ${event.action}`,
    `Detected: ${formatTime(event.timezone)} (${event.timezone || "Asia/Kolkata"})`,
    "",
    "SOURCE",
    `IP: ${event.ip || "unknown"}`,
    `Country: ${countryLabel(event.country)}${event.city ? ` (${event.city})` : ""}`,
    `Platform: ${client.platform}`,
    `Tool: ${client.tool}`,
  ];

  if (event.method) lines.push(`Method: ${event.method}`);
  if (event.path) lines.push(`Path: ${event.path}${event.query ? `?${event.query}` : ""}`);
  if (event.referer) lines.push(`Referer: ${cleanLine(event.referer, 300)}`);
  if (event.userAgent) lines.push(`User-Agent: ${cleanLine(event.userAgent, 400)}`);
  if (event.visitorId) lines.push(`Visitor: ${event.visitorId.slice(0, 12)}`);

  if (event.message) {
    lines.push("", "ATTEMPT", `"${cleanText(event.message, 800)}"`);
  }

  lines.push(
    "",
    "WHAT TO DO",
    "- A one-off probe is already blocked; no action is needed.",
    "- If this repeats from the same IP, block it in Vercel Firewall.",
    "- Chat attempts were blocked before they reached the AI model."
  );

  const text = lines.join("\n");

  const rows = [
    ["Category", category],
    ["Action", event.action],
    ["Detected", `${formatTime(event.timezone)} (${event.timezone || "Asia/Kolkata"})`],
    ["IP", event.ip || "unknown"],
    ["Country", `${countryLabel(event.country)}${event.city ? ` (${event.city})` : ""}`],
    ["Platform", client.platform],
    ["Tool", client.tool],
    ...(event.method ? [["Method", event.method]] : []),
    ...(event.path ? [["Path", `${event.path}${event.query ? `?${event.query}` : ""}`]] : []),
    ...(event.visitorId ? [["Visitor", event.visitorId.slice(0, 12)]] : []),
  ]
    .map(
      ([key, value]) =>
        `<tr><td style="padding:7px 12px;border-bottom:1px solid #e5e7eb;color:#6b7280;font-size:13px;white-space:nowrap;vertical-align:top;">${escapeHtml(
          String(key)
        )}</td><td style="padding:7px 12px;border-bottom:1px solid #e5e7eb;color:#111827;font-size:13px;">${escapeHtml(
          String(value)
        )}</td></tr>`
    )
    .join("");

  const attempt = event.message
    ? `<div style="margin-top:20px;">
         <div style="font-size:11px;color:#6b7280;letter-spacing:.08em;text-transform:uppercase;margin-bottom:8px;">Attempt</div>
         <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:14px;font-size:13px;line-height:1.6;color:#7f1d1d;white-space:pre-wrap;">${escapeHtml(
           cleanText(event.message, 800)
         )}</div>
       </div>`
    : "";

  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#f3f4f6;">
  <div style="background:#f3f4f6;padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;">
      <div style="background:#7f1d1d;padding:24px 26px;">
        <div style="font-size:18px;font-weight:600;color:#ffffff;">🚨 Security alert</div>
        <div style="font-size:13px;color:#fecaca;margin-top:4px;">${escapeHtml(category)}</div>
      </div>
      <div style="padding:24px 26px;">
        <p style="margin:0 0 6px;font-size:15px;">Hello Dev,</p>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.55;color:#374151;">A suspicious attempt was blocked on your portfolio. Details are below.</p>
        <table style="width:100%;border-collapse:collapse;">${rows}</table>
        ${attempt}
        <div style="margin-top:22px;padding:13px 15px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:9px;font-size:13px;line-height:1.6;color:#374151;">
          <strong>What to do:</strong> a one-off probe is already blocked, so no action is needed. If this repeats from the same IP, block it in Vercel Firewall. Chat attempts were stopped before they reached the AI model.
        </div>
      </div>
      <div style="padding:14px 26px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;">
        Dev Portfolio security monitor · ${escapeHtml(formatTime(event.timezone))}
      </div>
    </div>
  </div>
</body></html>`;

  return { subject, text, html };
}

/** Send a structured security alert to Dev. Never throws. */
export async function alertSecurityEvent(
  event: SecurityEvent
): Promise<SecurityAlertResult> {
  try {
    if (!alertsEnabled()) return "skipped";

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return "skipped";

    const key = `${event.source}:${event.category}:${event.ip || "unknown"}`;
    if (!shouldSend(key, Date.now())) return "deduped";

    const to = process.env.SECURITY_ALERT_EMAIL || process.env.LEAD_NOTIFY_EMAIL || "devdeveloper349@gmail.com";
    const from = process.env.LEAD_FROM_EMAIL || "Dev Portfolio <onboarding@resend.dev>";
    const { subject, text, html } = buildSecurityAlert(event);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    let response: Response;
    try {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from, to: [to], subject, text, html }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      console.error("Security alert email failed:", response.status);
      return "failed";
    }
    return "sent";
  } catch (error) {
    console.error(
      "Security alert failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return "failed";
  }
}

/** Exposed for tests: reset the in-memory alert throttle. */
export function resetSecurityAlertThrottle(): void {
  lastByKey.clear();
  globalWindowStart = 0;
  globalCount = 0;
}
