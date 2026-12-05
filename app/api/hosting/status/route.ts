import { NextResponse } from "next/server";
import { isHostingEngineEnabled } from "@/lib/hosting/feature-flag";
import { HostingProviderRegistry } from "@/lib/hosting/providers/registry";
import { DEFAULT_FREE_HOSTING_QUOTA } from "@/lib/hosting/usage/quota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!isHostingEngineEnabled()) {
    return NextResponse.json(
      {
        enabled: false,
        mode: "mock_disabled",
        error: "BYO AI Hosting Engine is currently disabled.",
      },
      { status: 403 }
    );
  }

  const registry = new HostingProviderRegistry();
  return NextResponse.json({
    enabled: true,
    mode: "local_mock",
    providers: registry.listProviders(),
    freeQuota: DEFAULT_FREE_HOSTING_QUOTA,
  });
}
