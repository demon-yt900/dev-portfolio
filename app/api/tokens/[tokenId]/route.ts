import { NextRequest, NextResponse } from "next/server";
import { ApiTokenError } from "@/lib/api-tokens/manager";
import { getApiTokenManager } from "@/lib/api-tokens/runtime";
import { redactApiTokens } from "@/lib/api-tokens/token";
import { AUTH_COOKIE, resolveAuthUser } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp, isJsonRequest, isSameOrigin } from "@/lib/request-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ tokenId: string }> };

function mapError(err: unknown): NextResponse {
  if (err instanceof ApiTokenError) {
    return NextResponse.json(
      { error: redactApiTokens(err.message), code: err.code },
      { status: err.statusCode }
    );
  }
  return NextResponse.json({ error: "Token action failed." }, { status: 500 });
}

export async function POST(request: NextRequest, context: RouteContext) {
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

  const rl = await rateLimit("api-tokens-mutate", `${user.sub}:${clientIp(request)}`, 30, 60);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfter) } }
    );
  }

  const { tokenId } = await context.params;
  let body: { action?: unknown };
  try {
    body = (await request.json()) as { action?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const manager = getApiTokenManager();
    if (body.action === "revoke") {
      const token = await manager.revokeToken(user.sub, tokenId);
      return NextResponse.json({ token });
    }
    if (body.action === "regenerate") {
      const created = await manager.regenerateToken(user.sub, tokenId);
      return NextResponse.json(created, { status: 201 });
    }
    return NextResponse.json(
      { error: "Action must be 'revoke' or 'regenerate'." },
      { status: 400 }
    );
  } catch (err) {
    return mapError(err);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Forbidden origin." }, { status: 403 });
  }

  const user = await resolveAuthUser(request.cookies.get(AUTH_COOKIE)?.value);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const { tokenId } = await context.params;
  try {
    const manager = getApiTokenManager();
    const token = await manager.revokeToken(user.sub, tokenId);
    return NextResponse.json({ revoked: true, token });
  } catch (err) {
    return mapError(err);
  }
}
