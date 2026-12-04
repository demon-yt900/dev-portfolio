import type { NextRequest } from "next/server";

/**
 * Best-effort client IP.
 *
 * On Vercel, x-forwarded-for and x-real-ip are set by the platform edge. When
 * self-hosting, only trust these headers if a trusted reverse proxy overwrites
 * them; otherwise a direct client can spoof the value. This function is used as
 * a secondary abuse safeguard, never as the only identity.
 */
export function clientIp(request: NextRequest | Request): string {
  const headers = request.headers;
  const forwarded = headers.get("x-vercel-forwarded-for") || headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * CSRF-style origin check for browser POSTs. Requests without an Origin header
 * (curl, server-to-server) are allowed through so the API remains usable; they
 * are still rate-limited. Cross-site browser requests are rejected.
 */
export function isSameOrigin(request: NextRequest | Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function isJsonRequest(request: NextRequest | Request): boolean {
  return (request.headers.get("content-type") || "").toLowerCase().includes("application/json");
}

/**
 * True when the original client request used HTTPS. Behind a proxy the
 * x-forwarded-proto header is authoritative; otherwise fall back to the URL.
 */
export function isSecureRequest(request: NextRequest | Request): boolean {
  const forwarded = (request.headers.get("x-forwarded-proto") || "").split(",")[0]?.trim();
  if (forwarded) return forwarded === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}
