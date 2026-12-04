import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_COOKIE,
  authCookieOptions,
  googleAuthConfigured,
  googleClientId,
  googleClientSecret,
  OAUTH_STATE_COOKIE,
  signAuthSession,
} from "@/lib/auth";
import { isSecureRequest } from "@/lib/request-guard";
import { getSigningSecret } from "@/lib/visitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function baseOrigin(request: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  return new URL(request.url).origin;
}

function errorRedirect(request: NextRequest, reason: string): NextResponse {
  const response = NextResponse.redirect(
    new URL(`/ai?auth_error=${encodeURIComponent(reason)}`, baseOrigin(request))
  );
  response.cookies.delete(OAUTH_STATE_COOKIE);
  return response;
}

export async function GET(request: NextRequest) {
  if (!googleAuthConfigured()) {
    return errorRedirect(request, "not_configured");
  }

  const url = new URL(request.url);
  const error = url.searchParams.get("error");
  if (error) {
    return errorRedirect(request, error);
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expectedState = request.cookies.get(OAUTH_STATE_COOKIE)?.value;

  if (!code || !state || !expectedState || state !== expectedState) {
    return errorRedirect(request, "invalid_state");
  }

  const redirectUri = `${baseOrigin(request)}/api/auth/google/callback`;

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: googleClientId(),
        client_secret: googleClientSecret(),
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });

    if (!tokenRes.ok) {
      return errorRedirect(request, "token_exchange_failed");
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return errorRedirect(request, "missing_access_token");
    }

    const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });

    if (!userRes.ok) {
      return errorRedirect(request, "userinfo_failed");
    }

    const profile = (await userRes.json()) as {
      sub?: string;
      email?: string;
      name?: string;
      picture?: string;
    };

    if (!profile.sub || !profile.email) {
      return errorRedirect(request, "incomplete_profile");
    }

    const secret = await getSigningSecret();
    const sessionToken = signAuthSession(
      {
        sub: profile.sub,
        email: profile.email,
        name: profile.name || profile.email.split("@")[0] || "Visitor",
        ...(profile.picture ? { picture: profile.picture } : {}),
      },
      secret
    );

    const response = NextResponse.redirect(new URL("/ai", baseOrigin(request)));
    response.cookies.set(
      AUTH_COOKIE,
      sessionToken,
      authCookieOptions(isSecureRequest(request))
    );
    response.cookies.delete(OAUTH_STATE_COOKIE);
    return response;
  } catch (err) {
    console.error("Google OAuth callback failed:", err instanceof Error ? err.message : err);
    return errorRedirect(request, "oauth_failed");
  }
}
