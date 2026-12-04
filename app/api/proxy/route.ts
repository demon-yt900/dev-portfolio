import { NextRequest, NextResponse } from "next/server";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import { isPrivateIp, resolvePublic, validateUrl } from "@/lib/ssrf";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp, isSameOrigin } from "@/lib/request-guard";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_BODY = 256 * 1024;
const MAX_RESPONSE = 512 * 1024;
const MAX_REDIRECTS = 4;

type HeaderPair = { key: string; value: string };

type ProxyBody = {
  url?: string;
  method?: string;
  headers?: HeaderPair[];
  body?: string;
};

const BLOCKED_HEADERS = new Set([
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "upgrade",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "cookie",
]);

function decodeBody(buffer: Buffer, encoding: string | undefined) {
  try {
    if (encoding === "gzip") return zlib.gunzipSync(buffer, { maxOutputLength: MAX_RESPONSE });
    if (encoding === "deflate") return zlib.inflateSync(buffer, { maxOutputLength: MAX_RESPONSE });
    if (encoding === "br") return zlib.brotliDecompressSync(buffer, { maxOutputLength: MAX_RESPONSE });
  } catch {
    return buffer.subarray(0, MAX_RESPONSE);
  }
  return buffer;
}

function requestOnce(
  url: URL,
  method: string,
  headers: Record<string, string>,
  body: string | undefined
): Promise<{
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  truncated: boolean;
  location?: string;
}> {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    const requestHeaders: Record<string, string> = {
      "user-agent": "Dev-Ecosystem-API-Lab/1.0",
      accept: "*/*",
      ...headers,
    };
    if (body !== undefined && !requestHeaders["content-type"]) {
      requestHeaders["content-type"] = "application/json";
    }

    const request = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname.replace(/^\[|\]$/g, ""),
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method,
        headers: requestHeaders,
        timeout: 12_000,
        lookup: ((hostname: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) => {
          dns.lookup(hostname, { all: true, verbatim: true }, (error, addresses) => {
            if (error) return callback(error);
            const bad = addresses.find((entry) => isPrivateIp(entry.address));
            if (bad) return callback(new Error("Blocked private network address."));
            if (options?.all) return callback(null, addresses);
            callback(null, addresses[0].address, addresses[0].family);
          });
        }) as unknown as typeof dns.lookup,
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;

        response.on("data", (chunk: Buffer) => {
          if (size >= MAX_RESPONSE) {
            truncated = true;
            return;
          }
          const remaining = MAX_RESPONSE - size;
          const slice = chunk.subarray(0, remaining);
          chunks.push(slice);
          size += slice.length;
          if (chunk.length > remaining) truncated = true;
        });

        response.on("end", () => {
          const raw = Buffer.concat(chunks);
          const decoded = decodeBody(raw, response.headers["content-encoding"]);
          const responseHeaders: Record<string, string> = {};
          for (const [key, value] of Object.entries(response.headers)) {
            if (Array.isArray(value)) responseHeaders[key] = value.join(", ");
            else if (typeof value === "string") responseHeaders[key] = value;
          }
          resolve({
            status: response.statusCode || 0,
            statusText: response.statusMessage || "",
            headers: responseHeaders,
            body: decoded.toString("utf8"),
            truncated,
            location: response.headers.location,
          });
        });

        response.on("error", reject);
      }
    );

    request.on("timeout", () => request.destroy(new Error("The target did not respond within 12 seconds.")));
    request.on("error", reject);
    if (body !== undefined) request.write(body);
    request.end();
  });
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-site requests are not allowed." }, { status: 403 });
  }

  const ip = clientIp(request);
  const limited = await rateLimit("api-proxy", ip, 30, 60);
  if (!limited.allowed) {
    return NextResponse.json(
      { error: "Rate limit reached. Wait a minute before sending more requests." },
      { status: 429, headers: { "Retry-After": String(limited.retryAfter) } }
    );
  }

  let payload: ProxyBody;
  try {
    payload = (await request.json()) as ProxyBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
  }

  const method = (payload.method || "GET").toUpperCase();
  if (!["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].includes(method)) {
    return NextResponse.json({ error: "Unsupported HTTP method." }, { status: 400 });
  }

  const rawBody = typeof payload.body === "string" ? payload.body : "";
  if (Buffer.byteLength(rawBody) > MAX_BODY) {
    return NextResponse.json({ error: "Request body is larger than 256 KB." }, { status: 413 });
  }

  const headers: Record<string, string> = {};
  for (const pair of Array.isArray(payload.headers) ? payload.headers : []) {
    if (!pair || typeof pair.key !== "string" || typeof pair.value !== "string") continue;
    const key = pair.key.trim().toLowerCase();
    if (!/^[!#$%&'*+\-.^_`|~0-9a-z]+$/.test(key)) {
      return NextResponse.json({ error: `Invalid header name: ${pair.key}` }, { status: 400 });
    }
    if (BLOCKED_HEADERS.has(key)) continue;
    if (/[\r\n]/.test(pair.value)) {
      return NextResponse.json({ error: `Invalid header value for ${key}.` }, { status: 400 });
    }
    headers[key] = pair.value;
  }

  let url: URL;
  try {
    url = validateUrl(String(payload.url || ""));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid URL." },
      { status: 400 }
    );
  }

  const started = Date.now();
  let redirects = 0;
  let current = url;
  let currentMethod = method;
  let currentBody = method === "GET" || method === "HEAD" ? undefined : rawBody;

  try {
    while (true) {
      await resolvePublic(current.hostname);
      const result = await requestOnce(current, currentMethod, headers, currentBody);
      if (result.location && [301, 302, 303, 307, 308].includes(result.status) && redirects < MAX_REDIRECTS) {
        redirects++;
        current = validateUrl(new URL(result.location, current).toString());
        if (result.status === 303 || ((result.status === 301 || result.status === 302) && currentMethod === "POST")) {
          currentMethod = "GET";
          currentBody = undefined;
        }
        continue;
      }

      return NextResponse.json({
        status: result.status,
        statusText: result.statusText,
        headers: result.headers,
        body: result.body,
        timeMs: Date.now() - started,
        bytes: Buffer.byteLength(result.body),
        truncated: result.truncated,
        finalUrl: current.toString(),
        redirects,
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed.";
    return NextResponse.json(
      {
        error:
          message.includes("Blocked") || message.includes("private") || message.includes("resolve")
            ? message
            : `Request failed: ${message}`,
      },
      { status: 400 }
    );
  }
}
