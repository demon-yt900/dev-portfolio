import { NextRequest, NextResponse } from "next/server";
import { ApiTokenError } from "@/lib/api-tokens/manager";
import { getApiTokenManager } from "@/lib/api-tokens/runtime";
import { redactApiTokens } from "@/lib/api-tokens/token";
import { AUTH_COOKIE, resolveAuthUser } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp, isJsonRequest, isSameOrigin } from "@/lib/request-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 32 * 1024;

function mapTokenError(err: unknown): NextResponse {
  if (err instanceof ApiTokenError) {
    const headers: Record<string, string> = {};
    if (err.retryAfter) headers["Retry-After"] = String(err.retryAfter);
    return NextResponse.json(
      { error: redactApiTokens(err.message), code: err.code },
      { status: err.statusCode, headers }
    );
  }
  return NextResponse.json(
    { error: "Token request failed." },
    { status: 500 }
  );
}

export async function GET(request: NextRequest) {
  const user = await resolveAuthUser(request.cookies.get(AUTH_COOKIE)?.value);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const rl = await rateLimit("api-tokens-list", `${user.sub}:${clientIp(request)}`, 60, 60);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfter) } }
    );
  }

  try {
    const manager = getApiTokenManager();
    const [tokens, analytics] = await Promise.all([
      manager.listTokens(user.sub),
      manager.getAnalytics(user.sub),
    ]);
    return NextResponse.json({ tokens, analytics });
  } catch (err) {
    return mapTokenError(err);
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Forbidden origin." }, { status: 403 });
  }
  if (!isJsonRequest(request)) {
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

  const rl = await rateLimit("api-tokens-create", `${user.sub}:${clientIp(request)}`, 20, 60);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfter) } }
    );
  }

  const rawText = await request.text().catch(() => "");
  if (Buffer.byteLength(rawText, "utf8") > MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: "Request payload too large." },
      { status: 413 }
    );
  }

  let body: {
    name?: unknown;
    description?: unknown;
    scopes?: unknown;
    ttlDays?: unknown;
    rateLimitPerMin?: unknown;
  };
  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: "JSON body must be an object." },
        { status: 400 }
      );
    }
    body = parsed as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const manager = getApiTokenManager();
    const created = await manager.createToken({
      userId: user.sub,
      name: typeof body.name === "string" ? body.name : "",
      description:
        typeof body.description === "string" ? body.description : undefined,
      scopes: body.scopes,
      ttlDays: typeof body.ttlDays === "number" ? body.ttlDays : undefined,
      rateLimitPerMin:
        typeof body.rateLimitPerMin === "number"
          ? body.rateLimitPerMin
          : undefined,
    });
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return mapTokenError(err);
  }
}
