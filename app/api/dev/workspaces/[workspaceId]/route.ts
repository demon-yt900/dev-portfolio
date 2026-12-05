import { NextRequest, NextResponse } from "next/server";
import {
  guardPhase4Request,
  mapPhase4Error,
  readBoundedJson,
} from "@/lib/dev-engine/api-guard";
import { getPhase4Runtime } from "@/lib/dev-engine/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ workspaceId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const guard = await guardPhase4Request(request, {
    rateLimitKeyPrefix: "dev-ws-get",
  });
  if (guard instanceof NextResponse) return guard;

  const { workspaceId } = await context.params;
  if (!workspaceId?.trim()) {
    return NextResponse.json({ error: "Missing workspaceId." }, { status: 400 });
  }

  try {
    const { workspaceManager } = getPhase4Runtime();
    const workspace = await workspaceManager.inspectWorkspace(
      guard.user.sub,
      workspaceId
    );
    const files = await workspaceManager.listFiles(guard.user.sub, workspaceId);
    return NextResponse.json({ workspace, files });
  } catch (err) {
    return mapPhase4Error(err);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const guard = await guardPhase4Request(request, {
    requireJson: true,
    rateLimitKeyPrefix: "dev-ws-patch",
    rateLimitMax: 30,
  });
  if (guard instanceof NextResponse) return guard;

  const { workspaceId } = await context.params;
  const parsed = await readBoundedJson<{ action?: unknown }>(request);
  if (!parsed.ok) return parsed.response;

  if (parsed.data.action !== "archive") {
    return NextResponse.json(
      { error: "Unsupported workspace action." },
      { status: 400 }
    );
  }

  try {
    const { workspaceManager } = getPhase4Runtime();
    const workspace = await workspaceManager.archiveWorkspace(
      guard.user.sub,
      workspaceId
    );
    return NextResponse.json({ workspace });
  } catch (err) {
    return mapPhase4Error(err);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const guard = await guardPhase4Request(request, {
    rateLimitKeyPrefix: "dev-ws-delete",
    rateLimitMax: 20,
  });
  if (guard instanceof NextResponse) return guard;

  const { workspaceId } = await context.params;
  try {
    const { workspaceManager } = getPhase4Runtime();
    await workspaceManager.deleteWorkspace(guard.user.sub, workspaceId);
    return NextResponse.json({ deleted: true, workspaceId });
  } catch (err) {
    return mapPhase4Error(err);
  }
}
