import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE, resolveAuthUser } from "@/lib/auth";
import { isDevEngineEnabled } from "@/lib/dev-engine/feature-flag";
import { validateHttpsMcpUrl } from "@/lib/dev-engine/mcp";
import { isJsonRequest, isSameOrigin } from "@/lib/request-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function disabledResponse() {
  return NextResponse.json(
    { enabled: false, error: "Development Engine is currently disabled." },
    { status: 403 }
  );
}

export async function GET(request: NextRequest) {
  if (!isDevEngineEnabled()) return disabledResponse();

  const user = await resolveAuthUser(request.cookies.get(AUTH_COOKIE)?.value);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  return NextResponse.json({
    enabled: true,
    userId: user.sub,
    connections: [],
  });
}

export async function POST(request: NextRequest) {
  if (!isDevEngineEnabled()) return disabledResponse();
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Forbidden origin." }, { status: 403 });
  }
  if (!isJsonRequest(request)) {
    return NextResponse.json({ error: "Expected application/json." }, { status: 415 });
  }

  const user = await resolveAuthUser(request.cookies.get(AUTH_COOKIE)?.value);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  let body: { transport?: string; endpointUrl?: string } = {};
  try {
    body = (await request.json()) as { transport?: string; endpointUrl?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (body.transport === "https_remote") {
    try {
      validateHttpsMcpUrl(String(body.endpointUrl || ""));
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Invalid MCP URL." },
        { status: 400 }
      );
    }
  }

  return NextResponse.json(
    { error: "Persistent MCP storage requires Phase 4/Neon setup." },
    { status: 501 }
  );
}
