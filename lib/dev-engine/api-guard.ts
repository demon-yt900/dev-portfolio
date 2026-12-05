/**
 * Shared Security & Validation Guard for Phase 4 Workspace/Worker API Routes.
 *
 * Enforces:
 * - DEV_ENGINE_ENABLED=false gating
 * - Same-origin validation on mutating requests
 * - JSON content-type & request size limits
 * - Authenticated user session (reusing lib/auth.ts)
 * - Fixed-window rate limiting (reusing lib/rate-limit.ts)
 * - Safe error responses without stack/secret leakage
 */

import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE, resolveAuthUser, type AuthUser } from "../auth";
import { rateLimit } from "../rate-limit";
import { clientIp, isJsonRequest, isSameOrigin } from "../request-guard";
import { isDevEngineEnabled } from "./feature-flag";
import { SandboxPolicyError } from "./sandbox/runner";
import { WorkerSecurityError } from "./worker/dispatcher";
import { WorkspaceSecurityError } from "./workspace/path-guard";

export const DEFAULT_MAX_JSON_BYTES = 256 * 1024; // 256 KB
export const MAX_FILE_WRITE_JSON_BYTES = 3 * 1024 * 1024; // 3 MB

export type GuardedContext = {
  user: AuthUser;
};

export async function guardPhase4Request(
  request: NextRequest,
  opts: {
    requireJson?: boolean;
    checkOrigin?: boolean;
    rateLimitKeyPrefix?: string;
    rateLimitMax?: number;
  } = {}
): Promise<GuardedContext | NextResponse> {
  if (!isDevEngineEnabled()) {
    return NextResponse.json(
      { enabled: false, error: "Development Engine is currently disabled." },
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

  const prefix = opts.rateLimitKeyPrefix ?? "dev-engine";
  const limit = opts.rateLimitMax ?? (isMutating ? 60 : 120);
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

export async function readBoundedJson<T extends Record<string, unknown>>(
  request: NextRequest,
  maxBytes: number = DEFAULT_MAX_JSON_BYTES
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

export function mapPhase4Error(err: unknown): NextResponse {
  if (err instanceof WorkspaceSecurityError) {
    const status =
      err.code === "FORBIDDEN"
        ? 403
        : err.code === "LIMIT_EXCEEDED"
          ? 413
          : err.code === "CORRUPTED_SNAPSHOT"
            ? 422
            : 400;
    return NextResponse.json({ error: err.message, code: err.code }, { status });
  }

  if (err instanceof SandboxPolicyError) {
    const status = err.code === "APPROVAL_REQUIRED" ? 409 : 403;
    return NextResponse.json(
      { error: err.message, code: err.code, approvalId: err.approvalId },
      { status }
    );
  }

  if (err instanceof WorkerSecurityError) {
    const status =
      err.code === "FORBIDDEN"
        ? 403
        : err.code === "NOT_FOUND"
          ? 404
          : err.code === "CONFLICT"
            ? 409
            : 400;
    return NextResponse.json({ error: err.message, code: err.code }, { status });
  }

  if (err instanceof Error) {
    const msg = err.message;
    if (msg.includes("not found")) {
      return NextResponse.json({ error: msg }, { status: 404 });
    }
    if (msg.includes("disabled")) {
      return NextResponse.json({ error: msg }, { status: 403 });
    }
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  return NextResponse.json({ error: "Internal request error." }, { status: 500 });
}
