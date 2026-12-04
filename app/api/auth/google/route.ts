import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  googleAuthConfigured,
  googleClientId,
  OAUTH_STATE_COOKIE,
  oauthStateCookieOptions,
} from "@/lib/auth";
import { isSecureRequest } from "@/lib/request-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function baseOrigin(request: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  return new URL(request.url).origin;
}

export async function GET(request: NextRequest) {
  if (!googleAuthConfigured()) {
    return NextResponse.redirect(new URL("/ai?auth_error=not_configured", request.url));
  }

  const state = randomBytes(24).toString("hex");
  const redirectUri = `${baseOrigin(request)}/api/auth/google/callback`;

  const params = new URLSearchParams({
    client_id: googleClientId(),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });

  const response = NextResponse.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  );
  response.cookies.set(
    OAUTH_STATE_COOKIE,
    state,
    oauthStateCookieOptions(isSecureRequest(request))
  );
  return response;
}
