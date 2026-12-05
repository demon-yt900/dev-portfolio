import { NextRequest, NextResponse } from "next/server";
import { authenticateApiTokenRequest } from "@/lib/api-tokens/auth-middleware";
import { isDevEngineEnabled } from "@/lib/dev-engine/feature-flag";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await authenticateApiTokenRequest(request, "dev:read");
  if (!auth.ok) return auth.response;

  if (!isDevEngineEnabled()) {
    return NextResponse.json(
      {
        enabled: false,
        error: "Development Engine is currently disabled (DEV_ENGINE_ENABLED=false).",
      },
      { status: 403, headers: auth.rateLimitHeaders }
    );
  }

  return NextResponse.json(
    {
      service: "BYO AI Development Engine API",
      scopeVerified: "dev:read",
      userId: auth.userId,
      tokenId: auth.token.id,
      enabled: true,
    },
    { headers: auth.rateLimitHeaders }
  );
}
