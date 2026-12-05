/**
 * Phase 4: Worker Plane Types & Adapter Interfaces
 *
 * Designed so local/mock adapters can be swapped for Cloud Tasks + Cloud Run
 * Gen 2 worker instances without changing ownership, idempotency, or retry invariants.
 */

import type { SandboxCommand, SandboxResult } from "../sandbox/types";

export type WorkerJobStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "timed_out";

export type WorkerJobType =
  | "sandbox_command"
  | "workspace_snapshot"
  | "workspace_task";

export type WorkerJob = {
  id: string;
  userId: string;
  workspaceId: string;
  idempotencyKey: string;
  type: WorkerJobType;
  command?: SandboxCommand;
  payload?: Record<string, unknown>;
  status: WorkerJobStatus;
  attempt: number;
  maxRetries: number;
  timeoutMs: number;
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  completedAt?: number;
  lastHeartbeatAt?: number;
  result?: WorkerResult;
  cancellation?: WorkerCancellation;
};

export type WorkerJobRequest = {
  userId: string;
  workspaceId: string;
  idempotencyKey: string;
  type: WorkerJobType;
  command?: SandboxCommand;
  payload?: Record<string, unknown>;
  maxRetries?: number;
  timeoutMs?: number;
};

export type WorkerHeartbeat = {
  jobId: string;
  userId: string;
  workspaceId: string;
  workerId: string;
  attempt: number;
  timestamp: number;
  progressMessage?: string;
};

export type WorkerResult = {
  jobId: string;
  userId: string;
  workspaceId: string;
  status: "completed" | "failed" | "cancelled" | "timed_out";
  sandboxResult?: SandboxResult;
  output?: Record<string, unknown>;
  error?: string;
  retryable: boolean;
  attempt: number;
  durationMs: number;
  finishedAt: number;
};

export type WorkerCancellation = {
  jobId: string;
  userId: string;
  reason: string;
  requestedAt: number;
  cancelledAt: number;
};

export type WorkerHealth = {
  adapterName: string;
  isMock: boolean;
  healthy: boolean;
  activeJobs: number;
  maxConcurrentJobs: number;
  checkedAt: number;
  details?: string;
};

export interface WorkerAdapter {
  readonly name: string;
  readonly isMock: boolean;
  executeJob(
    job: WorkerJob,
    opts: {
      signal: AbortSignal;
      onHeartbeat: (hb: WorkerHeartbeat) => Promise<void> | void;
    }
  ): Promise<WorkerResult>;
  cancelJob?(jobId: string, reason: string): Promise<void>;
  healthCheck(): Promise<WorkerHealth>;
}

export interface WorkerJobStore {
  save(job: WorkerJob): Promise<void>;
  getById(jobId: string): Promise<WorkerJob | null>;
  findByIdempotency(
    userId: string,
    workspaceId: string,
    idempotencyKey: string
  ): Promise<WorkerJob | null>;
  listByUser(userId: string, workspaceId?: string): Promise<WorkerJob[]>;
}
