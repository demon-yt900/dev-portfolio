import { NextRequest, NextResponse } from "next/server";
import {
  guardPhase4Request,
  mapPhase4Error,
  MAX_FILE_WRITE_JSON_BYTES,
  readBoundedJson,
} from "@/lib/dev-engine/api-guard";
import { getPhase4Runtime } from "@/lib/dev-engine/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ workspaceId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const guard = await guardPhase4Request(request, {
    rateLimitKeyPrefix: "dev-ws-files-read",
  });
  if (guard instanceof NextResponse) return guard;

  const { workspaceId } = await context.params;
  const relPath = request.nextUrl.searchParams.get("path");

  try {
    const { workspaceManager } = getPhase4Runtime();
    if (!relPath) {
      const files = await workspaceManager.listFiles(guard.user.sub, workspaceId);
      return NextResponse.json({ files });
    }
    const buf = await workspaceManager.readFile(
      guard.user.sub,
      workspaceId,
      relPath
    );
    return NextResponse.json({
      path: relPath,
      sizeBytes: buf.byteLength,
      content: buf.toString("utf8"),
    });
  } catch (err) {
    return mapPhase4Error(err);
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  const guard = await guardPhase4Request(request, {
    requireJson: true,
    rateLimitKeyPrefix: "dev-ws-files-write",
    rateLimitMax: 60,
  });
  if (guard instanceof NextResponse) return guard;

  const { workspaceId } = await context.params;
  const parsed = await readBoundedJson<{ path?: unknown; content?: unknown }>(
    request,
    MAX_FILE_WRITE_JSON_BYTES
  );
  if (!parsed.ok) return parsed.response;

  if (typeof parsed.data.path !== "string" || typeof parsed.data.content !== "string") {
    return NextResponse.json(
      { error: "Both 'path' and 'content' strings are required." },
      { status: 400 }
    );
  }

  try {
    const { workspaceManager } = getPhase4Runtime();
    const entry = await workspaceManager.writeFile(
      guard.user.sub,
      workspaceId,
      parsed.data.path,
      parsed.data.content
    );
    return NextResponse.json({ file: entry }, { status: 201 });
  } catch (err) {
    return mapPhase4Error(err);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const guard = await guardPhase4Request(request, {
    rateLimitKeyPrefix: "dev-ws-files-delete",
    rateLimitMax: 40,
  });
  if (guard instanceof NextResponse) return guard;

  const { workspaceId } = await context.params;
  let relPath = request.nextUrl.searchParams.get("path") || "";

  if (!relPath) {
    const parsed = await readBoundedJson<{ path?: unknown }>(request);
    if (!parsed.ok) return parsed.response;
    if (typeof parsed.data.path === "string") {
      relPath = parsed.data.path;
    }
  }

  if (!relPath.trim()) {
    return NextResponse.json({ error: "File 'path' is required." }, { status: 400 });
  }

  try {
    const { workspaceManager } = getPhase4Runtime();
    await workspaceManager.deleteFile(guard.user.sub, workspaceId, relPath);
    return NextResponse.json({ deleted: true, path: relPath });
  } catch (err) {
    return mapPhase4Error(err);
  }
}
