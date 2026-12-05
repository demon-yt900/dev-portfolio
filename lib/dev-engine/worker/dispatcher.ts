/**
 * Phase 4: Worker Plane Dispatcher
 *
 * Enforces:
 * - `DEV_ENGINE_ENABLED=true` feature flag gate.
 * - Strict `userId` + `workspaceId` ownership on dispatch, status, heartbeat, result & cancel.
 * - Idempotency scoped by `(userId, workspaceId, idempotencyKey)`.
 * - Bounded retries (`maxRetries` capped at `MAX_WORKER_RETRIES`).
 * - Timeout & explicit cancellation with stale-result protection.
 */

import { randomUUID } from "node:crypto";
import { assertDevEngineEnabled } from "../feature-flag";
import type { WorkspaceManager } from "../workspace/manager";
import { InMemoryWorkerJobStore, MockWorkerAdapter } from "./adapter";
import type {
  WorkerAdapter,
  WorkerCancellation,
  WorkerHealth,
  WorkerHeartbeat,
  WorkerJob,
  WorkerJobRequest,
  WorkerJobStore,
  WorkerResult,
} from "./types";

export const DEFAULT_WORKER_TIMEOUT_MS = 60_000;
export const MAX_WORKER_TIMEOUT_MS = 120_000;
export const DEFAULT_WORKER_MAX_RETRIES = 1;
export const MAX_WORKER_RETRIES = 3;

export class WorkerSecurityError extends Error {
  readonly code: "FORBIDDEN" | "INVALID_INPUT" | "NOT_FOUND" | "CONFLICT";

  constructor(code: WorkerSecurityError["code"], message: string) {
    super(message);
    this.name = "WorkerSecurityError";
    this.code = code;
  }
}

export class WorkerDispatcher {
  readonly store: WorkerJobStore;
  readonly adapter: WorkerAdapter;
  private readonly env: Record<string, string | undefined>;
  private readonly workspaceManager?: WorkspaceManager;
  private readonly activeControllers = new Map<string, AbortController>();
  private readonly heartbeats = new Map<string, WorkerHeartbeat[]>();

  constructor(opts: {
    store?: WorkerJobStore;
    adapter?: WorkerAdapter;
    env?: Record<string, string | undefined>;
    workspaceManager?: WorkspaceManager;
  } = {}) {
    this.store = opts.store ?? new InMemoryWorkerJobStore();
    this.env = opts.env ?? process.env;
    this.adapter =
      opts.adapter ??
      new MockWorkerAdapter();
    this.workspaceManager = opts.workspaceManager;
  }

  private assertEnabled(): void {
    assertDevEngineEnabled(this.env);
  }

  private async requireOwnedJob(userId: string, jobId: string): Promise<WorkerJob> {
    const uid = userId.trim();
    if (!uid) {
      throw new WorkerSecurityError("FORBIDDEN", "Authenticated userId is required.");
    }
    const job = await this.store.getById(jobId);
    if (!job) {
      throw new WorkerSecurityError("NOT_FOUND", "Worker job not found.");
    }
    if (job.userId !== uid) {
      throw new WorkerSecurityError(
        "FORBIDDEN",
        "Forbidden: cross-user worker job access denied."
      );
    }
    return job;
  }

  async dispatch(req: WorkerJobRequest): Promise<WorkerJob> {
    this.assertEnabled();
    const userId = req.userId.trim();
    const workspaceId = req.workspaceId.trim();
    const idempotencyKey = req.idempotencyKey.trim();

    if (!userId || !workspaceId || !idempotencyKey) {
      throw new WorkerSecurityError(
        "INVALID_INPUT",
        "userId, workspaceId, and idempotencyKey are required."
      );
    }

    if (this.workspaceManager) {
      await this.workspaceManager.inspectWorkspace(userId, workspaceId);
    }

    const existing = await this.store.findByIdempotency(
      userId,
      workspaceId,
      idempotencyKey
    );
    if (existing) {
      return existing;
    }

    const requestedRetries = req.maxRetries ?? DEFAULT_WORKER_MAX_RETRIES;
    const maxRetries = Math.max(
      0,
      Math.min(Math.floor(requestedRetries), MAX_WORKER_RETRIES)
    );

    const requestedTimeout = req.timeoutMs ?? DEFAULT_WORKER_TIMEOUT_MS;
    const timeoutMs =
      typeof requestedTimeout === "number" &&
      Number.isFinite(requestedTimeout) &&
      requestedTimeout > 0
        ? Math.min(requestedTimeout, MAX_WORKER_TIMEOUT_MS)
        : DEFAULT_WORKER_TIMEOUT_MS;

    const now = Date.now();
    const job: WorkerJob = {
      id: randomUUID(),
      userId,
      workspaceId,
      idempotencyKey,
      type: req.type,
      command: req.command
        ? { ...req.command, userId, workspaceId }
        : undefined,
      payload: req.payload ? { ...req.payload } : undefined,
      status: "queued",
      attempt: 0,
      maxRetries,
      timeoutMs,
      createdAt: now,
      updatedAt: now,
    };

    await this.store.save(job);
    return job;
  }

  async executeJob(userId: string, jobId: string): Promise<WorkerJob> {
    this.assertEnabled();
    let job = await this.requireOwnedJob(userId, jobId);

    if (
      job.status === "completed" ||
      job.status === "cancelled" ||
      job.status === "timed_out"
    ) {
      return job;
    }

    const controller = new AbortController();
    this.activeControllers.set(job.id, controller);

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, job.timeoutMs);

    try {
      const totalAllowedAttempts = job.maxRetries + 1;

      while (job.attempt < totalAllowedAttempts) {
        if (controller.signal.aborted) {
          break;
        }

        job.attempt += 1;
        job.status = "running";
        job.startedAt = job.startedAt ?? Date.now();
        job.updatedAt = Date.now();
        await this.store.save(job);

        const result = await this.adapter.executeJob(structuredClone(job), {
          signal: controller.signal,
          onHeartbeat: async (hb) => {
            await this.recordHeartbeat(hb);
          },
        });

        // Re-fetch to detect concurrent cancellation
        const latest = await this.store.getById(job.id);
        if (latest && latest.status === "cancelled") {
          return latest;
        }

        if (timedOut) {
          const timeoutRes: WorkerResult = {
            ...result,
            jobId: job.id,
            userId: job.userId,
            workspaceId: job.workspaceId,
            status: "timed_out",
            error: result.error || `Worker job timed out after ${job.timeoutMs}ms.`,
            retryable: false,
            finishedAt: Date.now(),
          };
          job.status = "timed_out";
          job.result = timeoutRes;
          job.completedAt = timeoutRes.finishedAt;
          job.updatedAt = timeoutRes.finishedAt;
          await this.store.save(job);
          return job;
        }

        // Verify ownership before accepting result
        this.assertResultOwnership(job, result);

        if (result.status === "completed") {
          job.status = "completed";
          job.result = result;
          job.completedAt = result.finishedAt;
          job.updatedAt = result.finishedAt;
          await this.store.save(job);
          return job;
        }

        if (result.status === "cancelled") {
          job.status = "cancelled";
          job.result = result;
          job.completedAt = result.finishedAt;
          job.updatedAt = result.finishedAt;
          await this.store.save(job);
          return job;
        }

        // Failed: retry only if retryable and attempts remain
        job.result = result;
        job.updatedAt = result.finishedAt;
        if (!result.retryable || job.attempt >= totalAllowedAttempts) {
          job.status = result.status === "timed_out" ? "timed_out" : "failed";
          job.completedAt = result.finishedAt;
          await this.store.save(job);
          return job;
        }

        await this.store.save(job);
      }

      // Aborted before or between attempts
      const now = Date.now();
      job.status = timedOut ? "timed_out" : "cancelled";
      job.completedAt = now;
      job.updatedAt = now;
      await this.store.save(job);
      return job;
    } finally {
      clearTimeout(timer);
      this.activeControllers.delete(job.id);
    }
  }

  private assertResultOwnership(job: WorkerJob, result: WorkerResult): void {
    if (
      result.jobId !== job.id ||
      result.userId !== job.userId ||
      result.workspaceId !== job.workspaceId
    ) {
      throw new WorkerSecurityError(
        "FORBIDDEN",
        "Forbidden: worker result ownership mismatch."
      );
    }
  }

  async recordHeartbeat(hb: WorkerHeartbeat): Promise<void> {
    this.assertEnabled();
    const job = await this.store.getById(hb.jobId);
    if (!job) {
      throw new WorkerSecurityError("NOT_FOUND", "Worker job not found.");
    }
    if (job.userId !== hb.userId.trim() || job.workspaceId !== hb.workspaceId) {
      throw new WorkerSecurityError(
        "FORBIDDEN",
        "Forbidden: worker heartbeat ownership mismatch."
      );
    }
    const list = this.heartbeats.get(job.id) ?? [];
    list.push({ ...hb });
    this.heartbeats.set(job.id, list);

    job.lastHeartbeatAt = hb.timestamp;
    job.updatedAt = hb.timestamp;
    await this.store.save(job);
  }

  async recordResult(userId: string, result: WorkerResult): Promise<WorkerJob> {
    this.assertEnabled();
    const job = await this.requireOwnedJob(userId, result.jobId);
    this.assertResultOwnership(job, result);

    if (job.status === "cancelled") {
      throw new WorkerSecurityError(
        "CONFLICT",
        "Cannot record result for a cancelled job."
      );
    }

    job.status = result.status;
    job.result = { ...result };
    job.completedAt = result.finishedAt;
    job.updatedAt = result.finishedAt;
    await this.store.save(job);
    return job;
  }

  async cancelJob(
    userId: string,
    jobId: string,
    reason = "Cancelled by user."
  ): Promise<WorkerJob> {
    this.assertEnabled();
    const job = await this.requireOwnedJob(userId, jobId);

    if (job.status === "completed" || job.status === "failed" || job.status === "timed_out") {
      return job;
    }

    const now = Date.now();
    const cancellation: WorkerCancellation = {
      jobId: job.id,
      userId: job.userId,
      reason: reason.trim().slice(0, 200) || "Cancelled by user.",
      requestedAt: now,
      cancelledAt: now,
    };

    const controller = this.activeControllers.get(job.id);
    if (controller) {
      controller.abort();
    }
    if (this.adapter.cancelJob) {
      await this.adapter.cancelJob(job.id, cancellation.reason);
    }

    job.status = "cancelled";
    job.cancellation = cancellation;
    job.completedAt = now;
    job.updatedAt = now;
    await this.store.save(job);
    return job;
  }

  async getJob(userId: string, jobId: string): Promise<WorkerJob> {
    this.assertEnabled();
    return this.requireOwnedJob(userId, jobId);
  }

  async listJobs(userId: string, workspaceId?: string): Promise<WorkerJob[]> {
    this.assertEnabled();
    const uid = userId.trim();
    if (!uid) {
      throw new WorkerSecurityError("FORBIDDEN", "Authenticated userId is required.");
    }
    return this.store.listByUser(uid, workspaceId);
  }

  async getHeartbeats(userId: string, jobId: string): Promise<WorkerHeartbeat[]> {
    this.assertEnabled();
    await this.requireOwnedJob(userId, jobId);
    return (this.heartbeats.get(jobId) ?? []).map((h) => ({ ...h }));
  }

  async getHealth(): Promise<WorkerHealth> {
    this.assertEnabled();
    return this.adapter.healthCheck();
  }
}
