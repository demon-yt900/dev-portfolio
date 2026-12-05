/**
 * In-Memory Worker Job Store & Mock Worker Adapter (Phase 4).
 *
 * IMPORTANT: `MockWorkerAdapter` is for local testing and contract verification.
 * It does NOT configure or launch Cloud Run / Cloud Tasks infrastructure.
 */

import { MockSandboxRunner, SandboxPolicyError } from "../sandbox/runner";
import { redactDevSecrets } from "../vault";
import type {
  WorkerAdapter,
  WorkerHealth,
  WorkerHeartbeat,
  WorkerJob,
  WorkerJobStore,
  WorkerResult,
} from "./types";

export class InMemoryWorkerJobStore implements WorkerJobStore {
  private readonly jobs = new Map<string, WorkerJob>();

  async save(job: WorkerJob): Promise<void> {
    this.jobs.set(job.id, structuredClone(job));
  }

  async getById(jobId: string): Promise<WorkerJob | null> {
    const found = this.jobs.get(jobId);
    return found ? structuredClone(found) : null;
  }

  async findByIdempotency(
    userId: string,
    workspaceId: string,
    idempotencyKey: string
  ): Promise<WorkerJob | null> {
    for (const job of this.jobs.values()) {
      if (
        job.userId === userId &&
        job.workspaceId === workspaceId &&
        job.idempotencyKey === idempotencyKey
      ) {
        return structuredClone(job);
      }
    }
    return null;
  }

  async listByUser(userId: string, workspaceId?: string): Promise<WorkerJob[]> {
    const uid = userId.trim();
    return [...this.jobs.values()]
      .filter(
        (j) =>
          j.userId === uid &&
          (workspaceId === undefined || j.workspaceId === workspaceId)
      )
      .map((j) => structuredClone(j));
  }
}

export type MockWorkerTaskHandler = (
  job: WorkerJob,
  ctx: {
    signal: AbortSignal;
    emitHeartbeat: (message?: string) => Promise<void>;
  }
) => Promise<{
  output?: Record<string, unknown>;
  error?: string;
  retryable?: boolean;
}>;

export class MockWorkerAdapter implements WorkerAdapter {
  readonly name = "mock-local-worker";
  readonly isMock = true;
  private activeJobs = 0;
  private readonly maxConcurrentJobs: number;
  private readonly sandboxRunner: MockSandboxRunner;
  private readonly taskHandler?: MockWorkerTaskHandler;
  private readonly secretsToRedact: string[];

  constructor(opts: {
    maxConcurrentJobs?: number;
    sandboxRunner?: MockSandboxRunner;
    taskHandler?: MockWorkerTaskHandler;
    secretsToRedact?: string[];
  } = {}) {
    this.maxConcurrentJobs = opts.maxConcurrentJobs ?? 8;
    this.sandboxRunner = opts.sandboxRunner ?? new MockSandboxRunner();
    this.taskHandler = opts.taskHandler;
    this.secretsToRedact = opts.secretsToRedact ?? [];
  }

  async executeJob(
    job: WorkerJob,
    opts: {
      signal: AbortSignal;
      onHeartbeat: (hb: WorkerHeartbeat) => Promise<void> | void;
    }
  ): Promise<WorkerResult> {
    if (this.activeJobs >= this.maxConcurrentJobs) {
      return {
        jobId: job.id,
        userId: job.userId,
        workspaceId: job.workspaceId,
        status: "failed",
        error: "Worker concurrency limit reached.",
        retryable: true,
        attempt: job.attempt,
        durationMs: 0,
        finishedAt: Date.now(),
      };
    }

    this.activeJobs += 1;
    const started = Date.now();
    const emitHeartbeat = async (progressMessage?: string) => {
      await opts.onHeartbeat({
        jobId: job.id,
        userId: job.userId,
        workspaceId: job.workspaceId,
        workerId: this.name,
        attempt: job.attempt,
        timestamp: Date.now(),
        progressMessage,
      });
    };

    try {
      await emitHeartbeat("started");

      if (opts.signal.aborted) {
        return {
          jobId: job.id,
          userId: job.userId,
          workspaceId: job.workspaceId,
          status: "cancelled",
          error: "Job cancelled before execution.",
          retryable: false,
          attempt: job.attempt,
          durationMs: Date.now() - started,
          finishedAt: Date.now(),
        };
      }

      if (job.type === "sandbox_command") {
        if (!job.command) {
          return {
            jobId: job.id,
            userId: job.userId,
            workspaceId: job.workspaceId,
            status: "failed",
            error: "Missing sandbox command payload.",
            retryable: false,
            attempt: job.attempt,
            durationMs: Date.now() - started,
            finishedAt: Date.now(),
          };
        }
        // Enforce job ownership on command before delegating to sandbox
        const scopedCmd = {
          ...job.command,
          userId: job.userId,
          workspaceId: job.workspaceId,
        };
        const sandboxRes = await this.sandboxRunner.execute(
          scopedCmd,
          undefined,
          opts.signal
        );
        await emitHeartbeat("sandbox_finished");

        const status = sandboxRes.timedOut
          ? "timed_out"
          : sandboxRes.cancelled
            ? "cancelled"
            : sandboxRes.exitCode === 0
              ? "completed"
              : "failed";

        return {
          jobId: job.id,
          userId: job.userId,
          workspaceId: job.workspaceId,
          status,
          sandboxResult: sandboxRes,
          error:
            status === "completed"
              ? undefined
              : redactDevSecrets(
                  sandboxRes.stderr || `Command exited with code ${sandboxRes.exitCode}`,
                  this.secretsToRedact
                ),
          retryable: status === "timed_out",
          attempt: job.attempt,
          durationMs: Date.now() - started,
          finishedAt: Date.now(),
        };
      }

      if (this.taskHandler) {
        const res = await this.taskHandler(job, {
          signal: opts.signal,
          emitHeartbeat,
        });
        if (res.error) {
          return {
            jobId: job.id,
            userId: job.userId,
            workspaceId: job.workspaceId,
            status: "failed",
            error: redactDevSecrets(res.error, this.secretsToRedact),
            retryable: res.retryable ?? false,
            attempt: job.attempt,
            durationMs: Date.now() - started,
            finishedAt: Date.now(),
          };
        }
        return {
          jobId: job.id,
          userId: job.userId,
          workspaceId: job.workspaceId,
          status: "completed",
          output: res.output ?? { ok: true },
          retryable: false,
          attempt: job.attempt,
          durationMs: Date.now() - started,
          finishedAt: Date.now(),
        };
      }

      await emitHeartbeat("completed");
      return {
        jobId: job.id,
        userId: job.userId,
        workspaceId: job.workspaceId,
        status: "completed",
        output: { ok: true, type: job.type },
        retryable: false,
        attempt: job.attempt,
        durationMs: Date.now() - started,
        finishedAt: Date.now(),
      };
    } catch (err) {
      const isPolicyErr = err instanceof SandboxPolicyError;
      const rawMsg = err instanceof Error ? err.message : "Worker execution error.";
      return {
        jobId: job.id,
        userId: job.userId,
        workspaceId: job.workspaceId,
        status: opts.signal.aborted ? "cancelled" : "failed",
        error: redactDevSecrets(rawMsg, this.secretsToRedact),
        retryable: !isPolicyErr && !opts.signal.aborted,
        attempt: job.attempt,
        durationMs: Date.now() - started,
        finishedAt: Date.now(),
      };
    } finally {
      this.activeJobs = Math.max(0, this.activeJobs - 1);
    }
  }

  async healthCheck(): Promise<WorkerHealth> {
    return {
      adapterName: this.name,
      isMock: this.isMock,
      healthy: this.activeJobs < this.maxConcurrentJobs,
      activeJobs: this.activeJobs,
      maxConcurrentJobs: this.maxConcurrentJobs,
      checkedAt: Date.now(),
      details: "Local mock worker adapter (not Cloud Run).",
    };
  }
}
