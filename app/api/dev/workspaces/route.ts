import { NextRequest, NextResponse } from "next/server";
import {
  guardPhase4Request,
  mapPhase4Error,
  readBoundedJson,
} from "@/lib/dev-engine/api-guard";
import { getPhase4Runtime } from "@/lib/dev-engine/runtime";
import type { ProjectCategory } from "@/lib/dev-engine/workspace/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_CATEGORIES = new Set<ProjectCategory>([
  "website",
  "web_app",
  "android_app",
  "backend_api",
  "game_2d",
  "game_3d",
  "general_software",
]);

export async function GET(request: NextRequest) {
  const guard = await guardPhase4Request(request, {
    rateLimitKeyPrefix: "dev-ws-list",
  });
  if (guard instanceof NextResponse) return guard;

  try {
    const { workspaceManager } = getPhase4Runtime();
    const workspaces = await workspaceManager.listWorkspaces(guard.user.sub);
    return NextResponse.json({ workspaces });
  } catch (err) {
    return mapPhase4Error(err);
  }
}

export async function POST(request: NextRequest) {
  const guard = await guardPhase4Request(request, {
    requireJson: true,
    rateLimitKeyPrefix: "dev-ws-create",
    rateLimitMax: 20,
  });
  if (guard instanceof NextResponse) return guard;

  const parsed = await readBoundedJson<{ name?: unknown; category?: unknown }>(
    request
  );
  if (!parsed.ok) return parsed.response;

  const name = typeof parsed.data.name === "string" ? parsed.data.name.trim() : "";
  const category =
    typeof parsed.data.category === "string" ? parsed.data.category.trim() : "";

  if (!name || name.length > 64) {
    return NextResponse.json(
      { error: "Workspace name must be 1 to 64 characters." },
      { status: 400 }
    );
  }
  if (!ALLOWED_CATEGORIES.has(category as ProjectCategory)) {
    return NextResponse.json(
      { error: "Invalid project category." },
      { status: 400 }
    );
  }

  try {
    const { workspaceManager } = getPhase4Runtime();
    const workspace = await workspaceManager.createWorkspace({
      userId: guard.user.sub,
      name,
      category: category as ProjectCategory,
    });
    return NextResponse.json({ workspace }, { status: 201 });
  } catch (err) {
    return mapPhase4Error(err);
  }
}
