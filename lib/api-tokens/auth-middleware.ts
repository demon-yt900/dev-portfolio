/**
 * Token-Based Authentication Middleware for External BYO AI APIs (`/api/v1/*`).
 *
 * Strictly separated from Google OAuth cookie authentication (`lib/auth.ts`).
 */

import { NextRequest, NextResponse } from "next/server";
import { ApiTokenError, type ApiTokenManager } from "./manager";
import { getApiTokenManager } from "./runtime";
import { redactApiTokens } from "./token";
import type { ApiTokenScope, PublicApiToken } from "./types";

export type TokenAuthResult =
  | {
      ok: true;
      userId: string;
      token: PublicApiToken;
      rateLimitHeaders: Record<string, string>;
    }
  | {
      ok: false;
      response: NextResponse;
    };

export async function authenticateApiTokenRequest(
  request: NextRequest,
  requiredScope: ApiTokenScope,
  manager: ApiTokenManager = getApiTokenManager()
): Promise<TokenAuthResult> {
  try {
    const auth = await manager.authenticateBearerToken({
      authorizationHeader: request.headers.get("authorization"),
      requiredScope,
      endpoint: request.nextUrl?.pathname || new URL(request.url).pathname,
    });

    return {
      ok: true,
      userId: auth.userId,
      token: auth.token,
      rateLimitHeaders: {
        "X-RateLimit-Limit": String(auth.rateLimit.limit),
        "X-RateLimit-Remaining": String(auth.rateLimit.remaining),
        "X-RateLimit-Reset": String(auth.rateLimit.resetAt),
      },
    };
  } catch (err) {
    if (err instanceof ApiTokenError) {
      const headers: Record<string, string> = {};
      if (err.retryAfter) {
        headers["Retry-After"] = String(err.retryAfter);
      }
      return {
        ok: false,
        response: NextResponse.json(
          { error: redactApiTokens(err.message), code: err.code },
          { status: err.statusCode, headers }
        ),
      };
    }

    return {
      ok: false,
      response: NextResponse.json(
        { error: "Authentication failed.", code: "UNAUTHORIZED" },
        { status: 401 }
      ),
    };
  }
}
