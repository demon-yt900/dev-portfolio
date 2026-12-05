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
    rateLimitKeyPrefix: "hosting-dom-list",
  });
  if (guard instanceof NextResponse) return guard;

  const projectId = request.nextUrl.searchParams.get("projectId") || undefined;
  try {
    const { domainManager } = getPhase5HostingRuntime();
    const domains = await domainManager.listDomains(guard.user.sub, projectId);
    return NextResponse.json({ domains });
  } catch (err) {
    return mapHostingError(err);
  }
}

export async function POST(request: NextRequest) {
  const guard = await guardHostingRequest(request, {
    requireJson: true,
    rateLimitKeyPrefix: "hosting-dom-mutate",
    rateLimitMax: 20,
  });
  if (guard instanceof NextResponse) return guard;

  const parsed = await readBoundedHostingJson<{
    action?: unknown;
    projectId?: unknown;
    domain?: unknown;
    domainId?: unknown;
  }>(request);
  if (!parsed.ok) return parsed.response;

  try {
    const { domainManager } = getPhase5HostingRuntime();

    if (parsed.data.action === "verify") {
      const domainId =
        typeof parsed.data.domainId === "string"
          ? parsed.data.domainId.trim()
          : "";
      if (!domainId) {
        return NextResponse.json(
          { error: "Field 'domainId' is required for verification." },
          { status: 400 }
        );
      }
      const domain = await domainManager.verifyDomainOwnership(
        guard.user.sub,
        domainId
      );
      return NextResponse.json({ domain });
    }

    const projectId =
      typeof parsed.data.projectId === "string"
        ? parsed.data.projectId.trim()
        : "";
    const domainName =
      typeof parsed.data.domain === "string" ? parsed.data.domain.trim() : "";

    if (!projectId || !domainName) {
      return NextResponse.json(
        { error: "Fields 'projectId' and 'domain' are required." },
        { status: 400 }
      );
    }

    const domain = await domainManager.attachExternalDomain({
      userId: guard.user.sub,
      projectId,
      domain: domainName,
    });
    return NextResponse.json({ domain }, { status: 201 });
  } catch (err) {
    return mapHostingError(err);
  }
}
