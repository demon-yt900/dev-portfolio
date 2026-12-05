import { NextRequest, NextResponse } from "next/server";
import {
  guardPhase4Request,
  mapPhase4Error,
  readBoundedJson,
} from "@/lib/dev-engine/api-guard";
import { getPhase4Runtime } from "@/lib/dev-engine/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ jobId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const guard = await guardPhase4Request(request, {
    rateLimitKeyPrefix: "dev-worker-get",
  });
  if (guard instanceof NextResponse) return guard;

  const { jobId } = await context.params;
  try {
    const { workerDispatcher } = getPhase4Runtime();
    const job = await workerDispatcher.getJob(guard.user.sub, jobId);
    const heartbeats = await workerDispatcher.getHeartbeats(
      guard.user.sub,
      jobId
    );
    return NextResponse.json({ job, heartbeats });
  } catch (err) {
    return mapPhase4Error(err);
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  const guard = await guardPhase4Request(request, {
    requireJson: true,
    rateLimitKeyPrefix: "dev-worker-action",
    rateLimitMax: 30,
  });
  if (guard instanceof NextResponse) return guard;

  const { jobId } = await context.params;
  const parsed = await readBoundedJson<{
    action?: unknown;
    reason?: unknown;
    approvalId?: unknown;
    decision?: unknown;
  }>(request);
  if (!parsed.ok) return parsed.response;

  const { workerDispatcher, approvalGate } = getPhase4Runtime();
  const action = parsed.data.action;

  try {
    if (action === "cancel") {
      const reason =
        typeof parsed.data.reason === "string"
          ? parsed.data.reason
          : "Cancelled by user.";
      const job = await workerDispatcher.cancelJob(
        guard.user.sub,
        jobId,
        reason
      );
      return NextResponse.json({ job });
    }

    if (action === "approve") {
      // Ensure caller owns the job before resolving approval
      await workerDispatcher.getJob(guard.user.sub, jobId);
      const approvalId =
        typeof parsed.data.approvalId === "string"
          ? parsed.data.approvalId.trim()
          : "";
      const decision = parsed.data.decision;
      if (
        !approvalId ||
        (decision !== "approved" && decision !== "rejected")
      ) {
        return NextResponse.json(
          { error: "Valid 'approvalId' and 'decision' ('approved'|'rejected') are required." },
          { status: 400 }
        );
      }
      const approval = approvalGate.resolveApproval(
        approvalId,
        guard.user.sub,
        decision
      );
      return NextResponse.json({ approval });
    }

    return NextResponse.json(
      { error: "Action must be 'cancel' or 'approve'." },
      { status: 400 }
    );
  } catch (err) {
    return mapPhase4Error(err);
  }
}
