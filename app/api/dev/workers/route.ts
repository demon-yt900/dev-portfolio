import { NextRequest, NextResponse } from "next/server";
import {
  guardPhase4Request,
  mapPhase4Error,
  readBoundedJson,
} from "@/lib/dev-engine/api-guard";
import { getPhase4Runtime } from "@/lib/dev-engine/runtime";
import type { WorkerJobType } from "@/lib/dev-engine/worker/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_JOB_TYPES = new Set<WorkerJobType>([
  "sandbox_command",
  "workspace_snapshot",
  "workspace_task",
]);

export async function GET(request: NextRequest) {
  const guard = await guardPhase4Request(request, {
    rateLimitKeyPrefix: "dev-worker-list",
  });
  if (guard instanceof NextResponse) return guard;

  try {
    const { workerDispatcher } = getPhase4Runtime();
    const healthOnly = request.nextUrl.searchParams.get("health") === "true";
    if (healthOnly) {
      const health = await workerDispatcher.getHealth();
      return NextResponse.json({ health });
    }
    const workspaceId =
      request.nextUrl.searchParams.get("workspaceId") || undefined;
    const jobs = await workerDispatcher.listJobs(guard.user.sub, workspaceId);
    return NextResponse.json({ jobs });
  } catch (err) {
    return mapPhase4Error(err);
  }
}

export async function POST(request: NextRequest) {
  const guard = await guardPhase4Request(request, {
    requireJson: true,
    rateLimitKeyPrefix: "dev-worker-dispatch",
    rateLimitMax: 30,
  });
  if (guard instanceof NextResponse) return guard;

  const parsed = await readBoundedJson<{
    workspaceId?: unknown;
    idempotencyKey?: unknown;
    type?: unknown;
    command?: unknown;
    payload?: unknown;
    maxRetries?: unknown;
    timeoutMs?: unknown;
    execute?: unknown;
  }>(request);
  if (!parsed.ok) return parsed.response;

  const workspaceId =
    typeof parsed.data.workspaceId === "string"
      ? parsed.data.workspaceId.trim()
      : "";
  const idempotencyKey =
    typeof parsed.data.idempotencyKey === "string"
      ? parsed.data.idempotencyKey.trim()
      : "";
  const jobType =
    typeof parsed.data.type === "string" ? parsed.data.type.trim() : "";

  if (!workspaceId || !idempotencyKey) {
    return NextResponse.json(
      { error: "Both 'workspaceId' and 'idempotencyKey' are required." },
      { status: 400 }
    );
  }
  if (!ALLOWED_JOB_TYPES.has(jobType as WorkerJobType)) {
    return NextResponse.json(
      { error: "Invalid worker job type." },
      { status: 400 }
    );
  }

  let validatedCommand:
    | {
        userId: string;
        workspaceId: string;
        executable: string;
        args: string[];
        cwdRelative?: string;
        approvalId?: string;
        timeoutMs?: number;
      }
    | undefined;

  if (jobType === "sandbox_command") {
    const rawCmd = parsed.data.command;
    if (!rawCmd || typeof rawCmd !== "object" || Array.isArray(rawCmd)) {
      return NextResponse.json(
        { error: "sandbox_command requires a 'command' object." },
        { status: 400 }
      );
    }
    const c = rawCmd as Record<string, unknown>;
    if (
      typeof c.executable !== "string" ||
      !Array.isArray(c.args) ||
      c.args.some((a) => typeof a !== "string")
    ) {
      return NextResponse.json(
        { error: "command requires string 'executable' and string[] 'args'." },
        { status: 400 }
      );
    }
    validatedCommand = {
      userId: guard.user.sub,
      workspaceId,
      executable: c.executable,
      args: c.args as string[],
      cwdRelative:
        typeof c.cwdRelative === "string" ? c.cwdRelative : undefined,
      approvalId: typeof c.approvalId === "string" ? c.approvalId : undefined,
      timeoutMs: typeof c.timeoutMs === "number" ? c.timeoutMs : undefined,
    };
  }

  try {
    const { workerDispatcher } = getPhase4Runtime();
    const job = await workerDispatcher.dispatch({
      userId: guard.user.sub,
      workspaceId,
      idempotencyKey,
      type: jobType as WorkerJobType,
      command: validatedCommand,
      payload:
        parsed.data.payload &&
        typeof parsed.data.payload === "object" &&
        !Array.isArray(parsed.data.payload)
          ? (parsed.data.payload as Record<string, unknown>)
          : undefined,
      maxRetries:
        typeof parsed.data.maxRetries === "number"
          ? parsed.data.maxRetries
          : undefined,
      timeoutMs:
        typeof parsed.data.timeoutMs === "number"
          ? parsed.data.timeoutMs
          : undefined,
    });

    if (parsed.data.execute === true && job.status === "queued") {
      const executed = await workerDispatcher.executeJob(guard.user.sub, job.id);
      return NextResponse.json({ job: executed }, { status: 201 });
    }

    return NextResponse.json({ job }, { status: 201 });
  } catch (err) {
    return mapPhase4Error(err);
  }
}
