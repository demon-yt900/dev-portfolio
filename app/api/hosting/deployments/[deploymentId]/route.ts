import { NextRequest, NextResponse } from "next/server";
import {
  guardHostingRequest,
  mapHostingError,
  readBoundedHostingJson,
} from "@/lib/hosting/api-guard";
import { getPhase5HostingRuntime } from "@/lib/hosting/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ deploymentId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const guard = await guardHostingRequest(request, {
    rateLimitKeyPrefix: "hosting-dep-get",
  });
  if (guard instanceof NextResponse) return guard;

  const { deploymentId } = await context.params;
  try {
    const { deploymentManager } = getPhase5HostingRuntime();
    const deployment = await deploymentManager.getDeployment(
      guard.user.sub,
      deploymentId
    );
    const logs = await deploymentManager.getDeploymentLogs(
      guard.user.sub,
      deploymentId
    );
    return NextResponse.json({ deployment, logs });
  } catch (err) {
    return mapHostingError(err);
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  const guard = await guardHostingRequest(request, {
    requireJson: true,
    rateLimitKeyPrefix: "hosting-dep-action",
    rateLimitMax: 30,
  });
  if (guard instanceof NextResponse) return guard;

  const { deploymentId } = await context.params;
  const parsed = await readBoundedHostingJson<{ action?: unknown }>(request);
  if (!parsed.ok) return parsed.response;

  const action = parsed.data.action;
  try {
    const { deploymentManager } = getPhase5HostingRuntime();
    if (action === "approve") {
      const deployment = await deploymentManager.approveAndPublishDeployment(
        guard.user.sub,
        deploymentId
      );
      return NextResponse.json({ deployment });
    }
    if (action === "cancel") {
      const deployment = await deploymentManager.cancelDeployment(
        guard.user.sub,
        deploymentId
      );
      return NextResponse.json({ deployment });
    }
    return NextResponse.json(
      { error: "Action must be 'approve' or 'cancel'." },
      { status: 400 }
    );
  } catch (err) {
    return mapHostingError(err);
  }
}
