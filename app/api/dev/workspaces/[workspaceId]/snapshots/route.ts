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
    rateLimitKeyPrefix: "dev-ws-snap-list",
  });
  if (guard instanceof NextResponse) return guard;

  const { workspaceId } = await context.params;
  try {
    const { workspaceManager } = getPhase4Runtime();
    await workspaceManager.inspectWorkspace(guard.user.sub, workspaceId);
    const snapshots = await workspaceManager.storage.snapshots.listSnapshots(
      guard.user.sub,
      workspaceId
    );
    return NextResponse.json({ snapshots });
  } catch (err) {
    return mapPhase4Error(err);
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  const guard = await guardPhase4Request(request, {
    requireJson: true,
    rateLimitKeyPrefix: "dev-ws-snap-mutate",
    rateLimitMax: 20,
  });
  if (guard instanceof NextResponse) return guard;

  const { workspaceId } = await context.params;
  const parsed = await readBoundedJson<{
    action?: unknown;
    idempotencyKey?: unknown;
    snapshotId?: unknown;
  }>(request);
  if (!parsed.ok) return parsed.response;

  const { workspaceManager } = getPhase4Runtime();
  const action = parsed.data.action;

  try {
    if (action === "create") {
      if (
        typeof parsed.data.idempotencyKey !== "string" ||
        !parsed.data.idempotencyKey.trim()
      ) {
        return NextResponse.json(
          { error: "Non-empty 'idempotencyKey' is required." },
          { status: 400 }
        );
      }
      const snapshot = await workspaceManager.createSnapshot(
        guard.user.sub,
        workspaceId,
        parsed.data.idempotencyKey
      );
      return NextResponse.json({ snapshot }, { status: 201 });
    }

    if (action === "restore") {
      if (
        typeof parsed.data.snapshotId !== "string" ||
        !parsed.data.snapshotId.trim()
      ) {
        return NextResponse.json(
          { error: "Non-empty 'snapshotId' is required." },
          { status: 400 }
        );
      }
      const restored = await workspaceManager.restoreSnapshot(
        guard.user.sub,
        workspaceId,
        parsed.data.snapshotId.trim()
      );
      return NextResponse.json({ restored });
    }

    return NextResponse.json(
      { error: "Action must be 'create' or 'restore'." },
      { status: 400 }
    );
  } catch (err) {
    return mapPhase4Error(err);
  }
}
