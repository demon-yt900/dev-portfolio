/**
 * SSRF & DNS-Rebinding Guard for Remote HTTPS MCP Connections.
 *
 * Reuses `lib/ssrf.ts` IP/hostname validation and adds:
 * - Strict HTTPS-only enforcement (HTTP rejected).
 * - DNS resolution pinning into `node:https` socket lookup to prevent TOCTOU DNS rebinding.
 * - TLS certificate verification strictly enabled (`rejectUnauthorized: true`).
 * - Safe manual redirect validation (re-validates every hop, max 3 hops).
 * - Request timeout and strict response byte cap.
 */

import https from "node:https";
import net from "node:net";
import {
  blockedHostname,
  isPrivateIp,
  resolvePublic,
  validateUrl,
} from "../../ssrf";
import { redactDevSecrets } from "../vault";

export const DEFAULT_MCP_TIMEOUT_MS = 15_000;
export const DEFAULT_MCP_MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_MCP_REDIRECTS = 3;

export type ResolvePublicFn = (
  hostname: string
) => Promise<{ address: string; family: number }>;

export type PinnedHttpsOptions = {
  url: string;
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxResponseBytes?: number;
  maxRedirects?: number;
  secretsToRedact?: string[];
  resolveFn?: ResolvePublicFn;
  /** Optional fetch override for unit tests; URL/DNS/redirect/size guards still execute. */
  fetchImpl?: typeof fetch;
};

export type PinnedHttpsResponse = {
  status: number;
  headers: Record<string, string>;
  bodyText: string;
  finalUrl: string;
};

export class McpTransportError extends Error {
  readonly code:
    | "INVALID_URL"
    | "SSRF_BLOCKED"
    | "UNSAFE_REDIRECT"
    | "TIMEOUT"
    | "TLS_ERROR"
    | "RESPONSE_TOO_LARGE"
    | "NETWORK_ERROR";

  constructor(
    code: McpTransportError["code"],
    message: string,
    secretsToRedact: string[] = []
  ) {
    super(redactDevSecrets(message, secretsToRedact));
    this.name = "McpTransportError";
    this.code = code;
  }
}

export function validateHttpsMcpUrl(raw: string): URL {
  let url: URL;
  try {
    url = validateUrl(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid MCP URL.";
    const isSsrf =
      msg.includes("Localhost") ||
      msg.includes("Private IP") ||
      msg.includes("credentials");
    throw new McpTransportError(isSsrf ? "SSRF_BLOCKED" : "INVALID_URL", msg);
  }

  if (url.protocol !== "https:") {
    throw new McpTransportError(
      "INVALID_URL",
      "Remote MCP servers must use HTTPS (https://)."
    );
  }

  const literal = url.hostname.replace(/^\[|\]$/g, "");
  if (blockedHostname(literal) || (net.isIP(literal) && isPrivateIp(literal))) {
    throw new McpTransportError(
      "SSRF_BLOCKED",
      "Remote MCP target resolves to a blocked or private host."
    );
  }

  return url;
}

export async function resolveAndVerifyPublicHost(
  hostname: string,
  resolveFn: ResolvePublicFn = resolvePublic
): Promise<{ address: string; family: number }> {
  let resolved: { address: string; family: number };
  try {
    resolved = await resolveFn(hostname);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "DNS resolution failed.";
    const isBlocked = msg.toLowerCase().includes("private");
    throw new McpTransportError(
      isBlocked ? "SSRF_BLOCKED" : "NETWORK_ERROR",
      msg
    );
  }

  if (!resolved?.address || isPrivateIp(resolved.address)) {
    throw new McpTransportError(
      "SSRF_BLOCKED",
      "Resolved IP address is private, loopback, or reserved."
    );
  }
  return resolved;
}

async function readStreamWithLimit(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<string> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel("Response exceeded maximum byte limit");
        throw new McpTransportError(
          "RESPONSE_TOO_LARGE",
          `MCP response exceeded ${maxBytes} bytes.`
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
}

function executePinnedNodeHttps(
  url: URL,
  pinned: { address: string; family: number },
  opts: PinnedHttpsOptions
): Promise<{ status: number; headers: Record<string, string>; bodyText: string }> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_MCP_TIMEOUT_MS;
  const maxBytes = opts.maxResponseBytes ?? DEFAULT_MCP_MAX_RESPONSE_BYTES;
  const secrets = opts.secretsToRedact || [];

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        protocol: "https:",
        hostname: url.hostname,
        port: url.port ? Number(url.port) : 443,
        path: `${url.pathname}${url.search}`,
        method: opts.method || "POST",
        headers: opts.headers,
        servername: url.hostname, // Preserve TLS SNI for certificate validation
        rejectUnauthorized: true, // Never disable TLS verification
        timeout: timeoutMs,
        lookup: (_host, _options, cb) => {
          // Pin the exact validated public IP to defeat DNS rebinding (TOCTOU)
          cb(null, pinned.address, pinned.family);
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        let settled = false;

        res.on("data", (chunk: Buffer) => {
          if (settled) return;
          total += chunk.byteLength;
          if (total > maxBytes) {
            settled = true;
            res.destroy();
            reject(
              new McpTransportError(
                "RESPONSE_TOO_LARGE",
                `MCP response exceeded ${maxBytes} bytes.`,
                secrets
              )
            );
            return;
          }
          chunks.push(chunk);
        });

        res.on("end", () => {
          if (settled) return;
          settled = true;
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (typeof v === "string") headers[k.toLowerCase()] = v;
            else if (Array.isArray(v) && v.length) headers[k.toLowerCase()] = v[0];
          }
          resolve({
            status: res.statusCode || 500,
            headers,
            bodyText: Buffer.concat(chunks).toString("utf8"),
          });
        });

        res.on("error", (err) => {
          if (settled) return;
          settled = true;
          reject(
            new McpTransportError("NETWORK_ERROR", err.message, secrets)
          );
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
      reject(
        new McpTransportError(
          "TIMEOUT",
          `MCP request timed out after ${timeoutMs}ms.`,
          secrets
        )
      );
    });

    req.on("error", (err) => {
      const msg = err.message || "HTTPS connection failed.";
      const isTls = /cert|tls|ssl|self[- ]signed|unable to verify/i.test(msg);
      reject(
        new McpTransportError(
          isTls ? "TLS_ERROR" : "NETWORK_ERROR",
          msg,
          secrets
        )
      );
    });

    if (opts.body) req.write(opts.body);
    req.end();
  });
}

/**
 * Executes an SSRF-safe, DNS-rebinding-protected HTTPS request with manual
 * redirect validation and strict response size / timeout limits.
 */
export async function pinnedHttpsRequest(
  opts: PinnedHttpsOptions
): Promise<PinnedHttpsResponse> {
  const maxRedirects = opts.maxRedirects ?? MAX_MCP_REDIRECTS;
  const maxBytes = opts.maxResponseBytes ?? DEFAULT_MCP_MAX_RESPONSE_BYTES;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_MCP_TIMEOUT_MS;
  const secrets = opts.secretsToRedact || [];

  let currentUrl = validateHttpsMcpUrl(opts.url);

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const pinned = await resolveAndVerifyPublicHost(
      currentUrl.hostname,
      opts.resolveFn
    );

    let status: number;
    let headers: Record<string, string>;
    let bodyText: string;

    if (opts.fetchImpl) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await opts.fetchImpl(currentUrl.toString(), {
          method: opts.method || "POST",
          headers: opts.headers,
          body: opts.body,
          redirect: "manual",
          signal: controller.signal,
        });
        status = res.status;
        headers = {};
        res.headers.forEach((v, k) => {
          headers[k.toLowerCase()] = v;
        });
        bodyText = res.body
          ? await readStreamWithLimit(res.body, maxBytes)
          : await res.text();
        if (Buffer.byteLength(bodyText, "utf8") > maxBytes) {
          throw new McpTransportError(
            "RESPONSE_TOO_LARGE",
            `MCP response exceeded ${maxBytes} bytes.`,
            secrets
          );
        }
      } catch (err) {
        if (err instanceof McpTransportError) throw err;
        if (
          err instanceof DOMException &&
          err.name === "AbortError"
        ) {
          throw new McpTransportError(
            "TIMEOUT",
            `MCP request timed out after ${timeoutMs}ms.`,
            secrets
          );
        }
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes("abort")) {
          throw new McpTransportError(
            "TIMEOUT",
            `MCP request timed out after ${timeoutMs}ms.`,
            secrets
          );
        }
        const isTls = /cert|tls|ssl|self[- ]signed/i.test(msg);
        throw new McpTransportError(
          isTls ? "TLS_ERROR" : "NETWORK_ERROR",
          msg,
          secrets
        );
      } finally {
        clearTimeout(timer);
      }
    } else {
      ({ status, headers, bodyText } = await executePinnedNodeHttps(
        currentUrl,
        pinned,
        opts
      ));
    }

    if (status >= 300 && status < 400) {
      const location = headers["location"];
      if (!location) {
        throw new McpTransportError(
          "UNSAFE_REDIRECT",
          "Redirect response missing Location header.",
          secrets
        );
      }
      if (hop >= maxRedirects) {
        throw new McpTransportError(
          "UNSAFE_REDIRECT",
          "Too many redirects from remote MCP server.",
          secrets
        );
      }
      let nextUrlStr: string;
      try {
        nextUrlStr = new URL(location, currentUrl).toString();
      } catch {
        throw new McpTransportError(
          "UNSAFE_REDIRECT",
          "Invalid redirect target URL.",
          secrets
        );
      }
      try {
        currentUrl = validateHttpsMcpUrl(nextUrlStr);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Unsafe redirect target.";
        throw new McpTransportError("UNSAFE_REDIRECT", msg, secrets);
      }
      continue;
    }

    return {
      status,
      headers,
      bodyText,
      finalUrl: currentUrl.toString(),
    };
  }

  throw new McpTransportError(
    "UNSAFE_REDIRECT",
    "Exceeded maximum redirect hops.",
    secrets
  );
}
