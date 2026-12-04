/**
 * Signed HttpOnly Google OAuth session for the portfolio AI assistant.
 *
 * Uses standard OAuth 2.0 Authorization Code flow with Google (`userinfo` / ID)
 * and stores a compact HMAC-SHA256 signed payload in an HttpOnly cookie.
 * When Google Auth is configured (`GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`),
 * the AI assistant ties the daily 20-question quota to the authenticated
 * Google `sub` instead of a resettable anonymous browser cookie.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { getSigningSecret } from "./visitor";

export const AUTH_COOKIE = "dev_auth";
export const OAUTH_STATE_COOKIE = "dev_oauth_state";
export const AUTH_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

export type AuthUser = {
  sub: string;
  email: string;
  name: string;
  picture?: string;
};

type SessionPayload = AuthUser & {
  exp: number;
};

export function googleAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

export function googleClientId(): string {
  return (process.env.GOOGLE_CLIENT_ID || "").trim();
}

export function googleClientSecret(): string {
  return (process.env.GOOGLE_CLIENT_SECRET || "").trim();
}

function signPayload(encoded: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`dev-portfolio/auth/v1:${encoded}`)
    .digest("hex");
}

export function signAuthSession(
  user: AuthUser,
  secret: string,
  now = Date.now()
): string {
  const payload: SessionPayload = {
    sub: user.sub,
    email: user.email,
    name: user.name,
    ...(user.picture ? { picture: user.picture } : {}),
    exp: now + AUTH_MAX_AGE_SECONDS * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const mac = signPayload(encoded, secret);
  return `${encoded}.${mac}`;
}

export function verifyAuthSession(
  value: string | undefined,
  secret: string,
  now = Date.now()
): AuthUser | null {
  if (!value) return null;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const encoded = value.slice(0, dot);
  const mac = value.slice(dot + 1);
  if (!/^[0-9a-f]{64}$/i.test(mac)) return null;

  const expected = signPayload(encoded, secret);
  const a = Buffer.from(mac, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as Partial<SessionPayload>;
    if (
      !parsed ||
      typeof parsed.sub !== "string" ||
      !parsed.sub ||
      typeof parsed.email !== "string" ||
      !parsed.email ||
      typeof parsed.name !== "string" ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= now
    ) {
      return null;
    }
    return {
      sub: parsed.sub,
      email: parsed.email,
      name: parsed.name,
      ...(typeof parsed.picture === "string" && parsed.picture
        ? { picture: parsed.picture }
        : {}),
    };
  } catch {
    return null;
  }
}

export async function resolveAuthUser(
  rawCookie: string | undefined
): Promise<AuthUser | null> {
  if (!rawCookie) return null;
  const secret = await getSigningSecret();
  return verifyAuthSession(rawCookie, secret);
}

/**
 * Quota key identity: authenticated Google users are keyed by their stable
 * Google `sub` so refreshing, clearing cookies, or switching browsers does not
 * reset their 24-hour quota.
 */
export function quotaIdentity(visitorId: string, user: AuthUser | null): string {
  return user ? `google:${user.sub}` : visitorId;
}

export function authCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: AUTH_MAX_AGE_SECONDS,
  };
}

export function oauthStateCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: 60 * 10, // 10 minutes
  };
}
