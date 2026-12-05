import { NextRequest, NextResponse } from "next/server";
import {
  guardHostingRequest,
  mapHostingError,
  readBoundedHostingJson,
} from "@/lib/hosting/api-guard";
import { getPhase5HostingRuntime } from "@/lib/hosting/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await guardHostingRequest(request, {
    rateLimitKeyPrefix: "hosting-dep-list",
  });
  if (guard instanceof NextResponse) return guard;

  const projectId = request.nextUrl.searchParams.get("projectId") || undefined;
  try {
    const { deploymentManager } = getPhase5HostingRuntime();
    const deployments = await deploymentManager.listDeployments(
      guard.user.sub,
      projectId
    );
    return NextResponse.json({ deployments });
  } catch (err) {
    return mapHostingError(err);
  }
}

export async function POST(request: NextRequest) {
  const guard = await guardHostingRequest(request, {
    requireJson: true,
    rateLimitKeyPrefix: "hosting-dep-create",
    rateLimitMax: 20,
  });
  if (guard instanceof NextResponse) return guard;

  const parsed = await readBoundedHostingJson<{
    action?: unknown;
    projectId?: unknown;
    idempotencyKey?: unknown;
    targetDeploymentId?: unknown;
  }>(request);
  if (!parsed.ok) return parsed.response;

  const projectId =
    typeof parsed.data.projectId === "string"
      ? parsed.data.projectId.trim()
      : "";
  if (!projectId) {
    return NextResponse.json(
      { error: "Field 'projectId' is required." },
      { status: 400 }
    );
  }

  try {
    const { deploymentManager } = getPhase5HostingRuntime();

    if (parsed.data.action === "rollback") {
      const targetId =
        typeof parsed.data.targetDeploymentId === "string"
          ? parsed.data.targetDeploymentId.trim()
          : "";
      if (!targetId) {
        return NextResponse.json(
          { error: "Field 'targetDeploymentId' is required for rollback." },
          { status: 400 }
        );
      }
      const deployment = await deploymentManager.rollbackDeployment(
        guard.user.sub,
        projectId,
        targetId
      );
      return NextResponse.json({ deployment }, { status: 201 });
    }

    const idempotencyKey =
      typeof parsed.data.idempotencyKey === "string"
        ? parsed.data.idempotencyKey.trim()
        : "";
    if (!idempotencyKey) {
      return NextResponse.json(
        { error: "Non-empty 'idempotencyKey' is required." },
        { status: 400 }
      );
    }

    const deployment = await deploymentManager.startDeployment({
      userId: guard.user.sub,
      projectId,
      idempotencyKey,
    });
    return NextResponse.json({ deployment }, { status: 201 });
  } catch (err) {
    return mapHostingError(err);
  }
}
