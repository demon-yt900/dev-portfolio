import { NextRequest, NextResponse } from "next/server";
import { authenticateApiTokenRequest } from "@/lib/api-tokens/auth-middleware";
import { isHostingEngineEnabled } from "@/lib/hosting/feature-flag";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await authenticateApiTokenRequest(request, "hosting:read");
  if (!auth.ok) return auth.response;

  if (!isHostingEngineEnabled()) {
    return NextResponse.json(
      {
        enabled: false,
        error: "BYO AI Hosting Engine is currently disabled (HOSTING_ENGINE_ENABLED=false).",
      },
      { status: 403, headers: auth.rateLimitHeaders }
    );
  }

  return NextResponse.json(
    {
      service: "BYO AI Hosting Engine API",
      scopeVerified: "hosting:read",
      userId: auth.userId,
      tokenId: auth.token.id,
      enabled: true,
    },
    { headers: auth.rateLimitHeaders }
  );
}
