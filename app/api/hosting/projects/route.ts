import { NextRequest, NextResponse } from "next/server";
import {
  guardHostingRequest,
  mapHostingError,
  readBoundedHostingJson,
} from "@/lib/hosting/api-guard";
import { getPhase5HostingRuntime } from "@/lib/hosting/runtime";
import type { HostingProjectType, HostingProviderId } from "@/lib/hosting/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await guardHostingRequest(request, {
    rateLimitKeyPrefix: "hosting-proj-list",
  });
  if (guard instanceof NextResponse) return guard;

  try {
    const { deploymentManager } = getPhase5HostingRuntime();
    const projects = await deploymentManager.listProjects(guard.user.sub);
    return NextResponse.json({ projects });
  } catch (err) {
    return mapHostingError(err);
  }
}

export async function POST(request: NextRequest) {
  const guard = await guardHostingRequest(request, {
    requireJson: true,
    rateLimitKeyPrefix: "hosting-proj-create",
    rateLimitMax: 20,
  });
  if (guard instanceof NextResponse) return guard;

  const parsed = await readBoundedHostingJson<{
    workspaceId?: unknown;
    name?: unknown;
    subdomain?: unknown;
    projectType?: unknown;
    providerId?: unknown;
    providerConnectionId?: unknown;
  }>(request);
  if (!parsed.ok) return parsed.response;

  const workspaceId =
    typeof parsed.data.workspaceId === "string"
      ? parsed.data.workspaceId.trim()
      : "";
  const name =
    typeof parsed.data.name === "string" ? parsed.data.name.trim() : "";
  const subdomain =
    typeof parsed.data.subdomain === "string"
      ? parsed.data.subdomain.trim()
      : "";
  const projectType =
    typeof parsed.data.projectType === "string"
      ? parsed.data.projectType.trim()
      : "";
  const providerId =
    typeof parsed.data.providerId === "string"
      ? parsed.data.providerId.trim()
      : "byoai";

  if (!workspaceId || !name || !subdomain || !projectType) {
    return NextResponse.json(
      {
        error:
          "Fields 'workspaceId', 'name', 'subdomain', and 'projectType' are required.",
      },
      { status: 400 }
    );
  }

  try {
    const { deploymentManager } = getPhase5HostingRuntime();
    const project = await deploymentManager.createProject({
      userId: guard.user.sub,
      workspaceId,
      name,
      subdomain,
      projectType: projectType as HostingProjectType,
      providerId: providerId as HostingProviderId,
      providerConnectionId:
        typeof parsed.data.providerConnectionId === "string"
          ? parsed.data.providerConnectionId.trim()
          : undefined,
    });
    return NextResponse.json({ project }, { status: 201 });
  } catch (err) {
    return mapHostingError(err);
  }
}
