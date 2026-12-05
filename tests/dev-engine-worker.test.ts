import assert from "node:assert/strict";
import test from "node:test";
import { MockSandboxRunner } from "../lib/dev-engine/sandbox/runner";
import {
  MAX_WORKER_RETRIES,
  MockWorkerAdapter,
  WorkerDispatcher,
  WorkerSecurityError,
} from "../lib/dev-engine/worker";
import { WorkspaceManager } from "../lib/dev-engine/workspace/manager";

const ENABLED_ENV = { DEV_ENGINE_ENABLED: "true" };
const DISABLED_ENV = { DEV_ENGINE_ENABLED: "false" };

test("Phase 4 Worker: blocks all operations when DEV_ENGINE_ENABLED=false", async () => {
  const dispatcher = new WorkerDispatcher({ env: DISABLED_ENV });
  await assert.rejects(
    () =>
      dispatcher.dispatch({
        userId: "alice",
        workspaceId: "ws-1",
        idempotencyKey: "job-1",
        type: "workspace_task",
      }),
    /disabled/i
  );
  await assert.rejects(() => dispatcher.getHealth(), /disabled/i);
});

test("Phase 4 Worker: enforces idempotency and cross-user isolation", async () => {
  const wsMgr = new WorkspaceManager({ env: ENABLED_ENV });
  const wsAlice = await wsMgr.createWorkspace({
    userId: "alice",
    name: "Alice WS",
    category: "web_app",
  });
  const wsBob = await wsMgr.createWorkspace({
    userId: "bob",
    name: "Bob WS",
    category: "web_app",
  });

  const dispatcher = new WorkerDispatcher({
    env: ENABLED_ENV,
    workspaceManager: wsMgr,
  });

  const job1 = await dispatcher.dispatch({
    userId: "alice",
    workspaceId: wsAlice.id,
    idempotencyKey: "same-key",
    type: "workspace_task",
  });
  const job1Dup = await dispatcher.dispatch({
    userId: "alice",
    workspaceId: wsAlice.id,
    idempotencyKey: "same-key",
    type: "workspace_task",
  });
  assert.equal(job1.id, job1Dup.id);

  // Cross-user workspace dispatch denied
  await assert.rejects(
    () =>
      dispatcher.dispatch({
        userId: "bob",
        workspaceId: wsAlice.id,
        idempotencyKey: "bob-hijack",
        type: "workspace_task",
      }),
    /forbidden/i
  );

  // Cross-user job lookup and cancel denied
  await assert.rejects(
    () => dispatcher.getJob("bob", job1.id),
    (err: unknown) =>
      err instanceof WorkerSecurityError && err.code === "FORBIDDEN"
  );
  await assert.rejects(
    () => dispatcher.cancelJob("bob", job1.id),
    (err: unknown) =>
      err instanceof WorkerSecurityError && err.code === "FORBIDDEN"
  );

  // Bob's own workspace with same idempotencyKey creates separate job
  const bobJob = await dispatcher.dispatch({
    userId: "bob",
    workspaceId: wsBob.id,
    idempotencyKey: "same-key",
    type: "workspace_task",
  });
  assert.notEqual(bobJob.id, job1.id);
});

test("Phase 4 Worker: enforces bounded retries and records heartbeats", async () => {
  let attempts = 0;
  const adapter = new MockWorkerAdapter({
    taskHandler: async (_job, ctx) => {
      attempts += 1;
      await ctx.emitHeartbeat(`attempt-${attempts}`);
      if (attempts < 3) {
        return { error: "Transient failure", retryable: true };
      }
      return { output: { recovered: true } };
    },
  });

  const dispatcher = new WorkerDispatcher({ env: ENABLED_ENV, adapter });
  const job = await dispatcher.dispatch({
    userId: "alice",
    workspaceId: "ws-1",
    idempotencyKey: "retry-job",
    type: "workspace_task",
    maxRetries: 99, // should be clamped to MAX_WORKER_RETRIES
  });
  assert.equal(job.maxRetries, MAX_WORKER_RETRIES);

  const completed = await dispatcher.executeJob("alice", job.id);
  assert.equal(completed.status, "completed");
  assert.equal(completed.attempt, 3);
  assert.deepEqual(completed.result?.output, { recovered: true });

  const hbs = await dispatcher.getHeartbeats("alice", job.id);
  assert.ok(hbs.length >= 3);
});

test("Phase 4 Worker: prevents worker result and heartbeat ownership bypass", async () => {
  const dispatcher = new WorkerDispatcher({ env: ENABLED_ENV });
  const job = await dispatcher.dispatch({
    userId: "alice",
    workspaceId: "ws-alice",
    idempotencyKey: "own-check",
    type: "workspace_task",
  });

  await assert.rejects(
    () =>
      dispatcher.recordResult("alice", {
        jobId: job.id,
        userId: "bob",
        workspaceId: "ws-alice",
        status: "completed",
        retryable: false,
        attempt: 1,
        durationMs: 5,
        finishedAt: Date.now(),
      }),
    (err: unknown) =>
      err instanceof WorkerSecurityError && err.code === "FORBIDDEN"
  );

  await assert.rejects(
    () =>
      dispatcher.recordHeartbeat({
        jobId: job.id,
        userId: "alice",
        workspaceId: "ws-other",
        workerId: "w-1",
        attempt: 1,
        timestamp: Date.now(),
      }),
    (err: unknown) =>
      err instanceof WorkerSecurityError && err.code === "FORBIDDEN"
  );
});

test("Phase 4 Worker: supports timeout, cancellation, and health check", async () => {
  const slowAdapter = new MockWorkerAdapter({
    taskHandler: (_job, ctx) =>
      new Promise((resolve) => {
        ctx.signal.addEventListener(
          "abort",
          () => resolve({ error: "aborted", retryable: false }),
          { once: true }
        );
      }),
  });

  const dispatcher = new WorkerDispatcher({
    env: ENABLED_ENV,
    adapter: slowAdapter,
  });

  const health = await dispatcher.getHealth();
  assert.equal(health.healthy, true);
  assert.equal(health.isMock, true);

  const timeoutJob = await dispatcher.dispatch({
    userId: "alice",
    workspaceId: "ws-1",
    idempotencyKey: "timeout-1",
    type: "workspace_task",
    timeoutMs: 25,
  });
  const timedOut = await dispatcher.executeJob("alice", timeoutJob.id);
  assert.equal(timedOut.status, "timed_out");

  const cancelJob = await dispatcher.dispatch({
    userId: "alice",
    workspaceId: "ws-1",
    idempotencyKey: "cancel-1",
    type: "workspace_task",
    timeoutMs: 5000,
  });
  setTimeout(() => {
    void dispatcher.cancelJob("alice", cancelJob.id, "User stopped job");
  }, 20);
  const cancelled = await dispatcher.executeJob("alice", cancelJob.id);
  assert.equal(cancelled.status, "cancelled");

  // Sandbox command job integration
  const sandboxRunner = new MockSandboxRunner({ env: ENABLED_ENV });
  const sbDispatcher = new WorkerDispatcher({
    env: ENABLED_ENV,
    adapter: new MockWorkerAdapter({ sandboxRunner }),
  });
  const sbJob = await sbDispatcher.dispatch({
    userId: "alice",
    workspaceId: "ws-1",
    idempotencyKey: "sb-1",
    type: "sandbox_command",
    command: {
      userId: "bob", // should be overridden by job's authenticated userId
      workspaceId: "ws-1",
      executable: "node",
      args: ["index.js"],
    },
  });
  const sbDone = await sbDispatcher.executeJob("alice", sbJob.id);
  assert.equal(sbDone.status, "completed");
  assert.equal(sbDone.result?.sandboxResult?.exitCode, 0);
});
