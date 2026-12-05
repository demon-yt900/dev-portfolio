import { NextRequest, NextResponse } from "next/server";
import { guardHostingRequest, mapHostingError } from "@/lib/hosting/api-guard";
import { getPhase5HostingRuntime } from "@/lib/hosting/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await guardHostingRequest(request, {
    rateLimitKeyPrefix: "hosting-usage-get",
  });
  if (guard instanceof NextResponse) return guard;

  try {
    const { deploymentManager } = getPhase5HostingRuntime();
    const data = await deploymentManager.getUsageAndQuota(guard.user.sub);
    return NextResponse.json(data);
  } catch (err) {
    return mapHostingError(err);
  }
}
