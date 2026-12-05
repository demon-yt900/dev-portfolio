/**
 * Phase 4 Local Runtime Container (Workspace, Sandbox, Worker).
 *
 * Uses in-memory adapters for local development and testing.
 * Production deployments will wire Neon, GCS, and Cloud Run/Cloud Tasks.
 */

import { CommandApprovalGate, MockSandboxRunner } from "./sandbox/runner";
import { MockWorkerAdapter } from "./worker/adapter";
import { WorkerDispatcher } from "./worker/dispatcher";
import { WorkspaceManager } from "./workspace/manager";

export type Phase4Runtime = {
  workspaceManager: WorkspaceManager;
  approvalGate: CommandApprovalGate;
  sandboxRunner: MockSandboxRunner;
  workerDispatcher: WorkerDispatcher;
};

let cachedRuntime: Phase4Runtime | null = null;

export function createPhase4Runtime(
  env: Record<string, string | undefined> = process.env
): Phase4Runtime {
  const workspaceManager = new WorkspaceManager({ env });
  const approvalGate = new CommandApprovalGate();
  const sandboxRunner = new MockSandboxRunner({ env, approvalGate });
  const adapter = new MockWorkerAdapter({ sandboxRunner });
  const workerDispatcher = new WorkerDispatcher({
    env,
    adapter,
    workspaceManager,
  });

  return {
    workspaceManager,
    approvalGate,
    sandboxRunner,
    workerDispatcher,
  };
}

export function getPhase4Runtime(): Phase4Runtime {
  if (!cachedRuntime) {
    cachedRuntime = createPhase4Runtime();
  }
  return cachedRuntime;
}
