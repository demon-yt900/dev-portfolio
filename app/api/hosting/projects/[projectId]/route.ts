import { NextRequest, NextResponse } from "next/server";
import { guardHostingRequest, mapHostingError } from "@/lib/hosting/api-guard";
import { getPhase5HostingRuntime } from "@/lib/hosting/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ projectId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const guard = await guardHostingRequest(request, {
    rateLimitKeyPrefix: "hosting-proj-get",
  });
  if (guard instanceof NextResponse) return guard;

  const { projectId } = await context.params;
  try {
    const { deploymentManager, domainManager } = getPhase5HostingRuntime();
    const project = await deploymentManager.getProject(guard.user.sub, projectId);
    const deployments = await deploymentManager.listDeployments(
      guard.user.sub,
      projectId
    );
    const domains = await domainManager.listDomains(guard.user.sub, projectId);
    return NextResponse.json({ project, deployments, domains });
  } catch (err) {
    return mapHostingError(err);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const guard = await guardHostingRequest(request, {
    rateLimitKeyPrefix: "hosting-proj-del",
    rateLimitMax: 20,
  });
  if (guard instanceof NextResponse) return guard;

  const { projectId } = await context.params;
  try {
    const { deploymentManager } = getPhase5HostingRuntime();
    await deploymentManager.deleteProject(guard.user.sub, projectId);
    return NextResponse.json({ deleted: true, projectId });
  } catch (err) {
    return mapHostingError(err);
  }
}
