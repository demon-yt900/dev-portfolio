/**
 * Shared Security & Validation Guard for Phase 5 Hosting API Routes.
 *
 * Enforces:
 * - HOSTING_ENGINE_ENABLED=false gating
 * - Same-origin validation on mutating requests
 * - JSON content-type & request size limits
 * - Authenticated user session (reusing lib/auth.ts)
 * - Fixed-window rate limiting (reusing lib/rate-limit.ts)
 * - Secret redaction & safe error mapping
 */

import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE, resolveAuthUser, type AuthUser } from "../auth";
import { rateLimit } from "../rate-limit";
import { clientIp, isJsonRequest, isSameOrigin } from "../request-guard";
import { isHostingEngineEnabled } from "./feature-flag";
import { redactHostingSecrets } from "./security/credentials";
import { HostingSecurityError } from "./security/policy";

export const DEFAULT_HOSTING_MAX_JSON_BYTES = 128 * 1024; // 128 KB

export type HostingGuardedContext = {
  user: AuthUser;
};

export async function guardHostingRequest(
  request: NextRequest,
  opts: {
    requireJson?: boolean;
    checkOrigin?: boolean;
    rateLimitKeyPrefix?: string;
    rateLimitMax?: number;
  } = {}
): Promise<HostingGuardedContext | NextResponse> {
  if (!isHostingEngineEnabled()) {
    return NextResponse.json(
      {
        enabled: false,
        error: "BYO AI Hosting Engine is currently disabled.",
      },
      { status: 403 }
    );
  }

  const isMutating = request.method !== "GET" && request.method !== "HEAD";
  if ((opts.checkOrigin ?? isMutating) && !isSameOrigin(request)) {
    return NextResponse.json({ error: "Forbidden origin." }, { status: 403 });
  }

  if (opts.requireJson && !isJsonRequest(request)) {
    return NextResponse.json(
      { error: "Expected application/json." },
      { status: 415 }
    );
  }

  const user = await resolveAuthUser(request.cookies.get(AUTH_COOKIE)?.value);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const prefix = opts.rateLimitKeyPrefix ?? "hosting";
  const limit = opts.rateLimitMax ?? (isMutating ? 40 : 120);
  const ip = clientIp(request);
  const rl = await rateLimit(prefix, `${user.sub}:${ip}`, limit, 60);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please retry shortly." },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfter) },
      }
    );
  }

  return { user };
}

export async function readBoundedHostingJson<T extends Record<string, unknown>>(
  request: NextRequest,
  maxBytes: number = DEFAULT_HOSTING_MAX_JSON_BYTES
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: `Request payload exceeds ${maxBytes} bytes.` },
          { status: 413 }
        ),
      };
    }
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Failed to read request body." },
        { status: 400 }
      ),
    };
  }

  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `Request payload exceeds ${maxBytes} bytes.` },
        { status: 413 }
      ),
    };
  }

  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "JSON body must be an object." },
          { status: 400 }
        ),
      };
    }
    return { ok: true, data: parsed as T };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }),
    };
  }
}

export function mapHostingError(err: unknown): NextResponse {
  if (err instanceof HostingSecurityError) {
    const status =
      err.code === "FORBIDDEN"
        ? 403
        : err.code === "NOT_FOUND"
          ? 404
          : err.code === "CONFLICT"
            ? 409
            : err.code === "QUOTA_EXCEEDED"
              ? 429
              : 400;
    return NextResponse.json(
      { error: redactHostingSecrets(err.message), code: err.code },
      { status }
    );
  }

  if (err instanceof Error) {
    const safeMsg = redactHostingSecrets(err.message);
    if (safeMsg.includes("disabled")) {
      return NextResponse.json({ error: safeMsg }, { status: 403 });
    }
    if (safeMsg.includes("not found")) {
      return NextResponse.json({ error: safeMsg }, { status: 404 });
    }
    return NextResponse.json({ error: safeMsg }, { status: 400 });
  }

  return NextResponse.json(
    { error: "Internal hosting request error." },
    { status: 500 }
  );
}
