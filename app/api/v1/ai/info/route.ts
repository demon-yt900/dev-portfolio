import { NextRequest, NextResponse } from "next/server";
import { authenticateApiTokenRequest } from "@/lib/api-tokens/auth-middleware";
import { listProviderCapabilities } from "@/lib/dev-engine/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await authenticateApiTokenRequest(request, "ai:read");
  if (!auth.ok) return auth.response;

  return NextResponse.json(
    {
      service: "BYO AI Platform API",
      scopeVerified: "ai:read",
      userId: auth.userId,
      tokenId: auth.token.id,
      tokenHint: auth.token.tokenHint,
      providers: listProviderCapabilities(),
    },
    { headers: auth.rateLimitHeaders }
  );
}
