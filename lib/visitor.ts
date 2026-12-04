/**
 * Anonymous visitor identity for the AI quota.
 *
 * The browser receives an HttpOnly, SameSite=Lax cookie containing a random
 * UUID and an HMAC signature. The server verifies the signature, so editing
 * the cookie cannot impersonate another visitor. The cookie is not readable by
 * page JavaScript and it is not localStorage.
 *
 * Limitation: a visitor can still delete the cookie or use a private window to
 * obtain a new anonymous identity. The per-IP daily limit is the secondary
 * safeguard for that case. There is no invasive device fingerprinting.
 */

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

export const VISITOR_COOKIE = "dev_vid";
export const VISITOR_MAX_AGE_SECONDS = 60 * 60 * 24 * 400; // 400 days

let ephemeralSecret: string | null = null;

async function readOrCreateSecret(): Promise<string> {
  const fromEnv = process.env.AI_QUOTA_SECRET;
  if (fromEnv && fromEnv.length >= 32) return fromEnv;
  if (ephemeralSecret) return ephemeralSecret;

  const file = process.env.QUOTA_SECRET_FILE || path.join(process.cwd(), ".data", "visitor-secret");
  try {
    const existing = (await fs.readFile(file, "utf8")).trim();
    if (existing.length >= 32) return existing;
  } catch {
    /* create below */
  }

  const created = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, created, { mode: 0o600, flag: "wx" });
    return created;
  } catch {
    // Another request may have created it first.
    try {
      const existing = (await fs.readFile(file, "utf8")).trim();
      if (existing.length >= 32) return existing;
    } catch {
      /* fall through */
    }
    ephemeralSecret = created;
    return created;
  }
}

export function signVisitorId(id: string, secret: string): string {
  const mac = createHmac("sha256", secret).update(id).digest("hex");
  return `${id}.${mac}`;
}

export function verifyVisitorId(value: string | undefined, secret: string): string | null {
  if (!value) return null;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const id = value.slice(0, dot);
  const mac = value.slice(dot + 1);
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f]{64}$/i.test(mac)) return null;
  const expected = createHmac("sha256", secret).update(id).digest("hex");
  const a = Buffer.from(mac, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return id;
}

export type ResolvedVisitor = {
  id: string;
  cookieValue: string;
  isNew: boolean;
  secure: boolean;
};

export async function resolveVisitor(
  rawCookie: string | undefined,
  secure = false
): Promise<ResolvedVisitor> {
  const secret = await readOrCreateSecret();
  const existing = verifyVisitorId(rawCookie, secret);
  if (existing) {
    return { id: existing, cookieValue: signVisitorId(existing, secret), isNew: false, secure };
  }
  const id = randomUUID();
  return { id, cookieValue: signVisitorId(id, secret), isNew: true, secure };
}

export function visitorCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: VISITOR_MAX_AGE_SECONDS,
  };
}
