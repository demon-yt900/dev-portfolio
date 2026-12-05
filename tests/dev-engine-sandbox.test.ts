import assert from "node:assert/strict";
import test from "node:test";
import {
  assessCommandPermission,
  CommandApprovalGate,
  DEFAULT_SANDBOX_POLICY,
  filterSandboxEnv,
  MockSandboxRunner,
  SandboxPolicyError,
} from "../lib/dev-engine/sandbox";

const ENABLED_ENV = { DEV_ENGINE_ENABLED: "true" };
const DISABLED_ENV = { DEV_ENGINE_ENABLED: "false" };

test("Phase 4 Sandbox: blocks execution when DEV_ENGINE_ENABLED=false", async () => {
  const runner = new MockSandboxRunner({ env: DISABLED_ENV });
  await assert.rejects(
    () =>
      runner.execute({
        userId: "alice",
        workspaceId: "ws-1",
        executable: "node",
        args: ["index.js"],
      }),
    /disabled/i
  );
});

test("Phase 4 Sandbox: enforces executable allowlist, shell injection, and argument injection", () => {
  assert.equal(
    assessCommandPermission({
      userId: "alice",
      workspaceId: "ws-1",
      executable: "npm",
      args: ["test"],
    }).decision,
    "allow"
  );

  // Denied shells and dangerous binaries
  for (const exe of ["bash", "sh", "rm", "curl", "docker", "env", "/usr/bin/node"]) {
    assert.equal(
      assessCommandPermission({
        userId: "alice",
        workspaceId: "ws-1",
        executable: exe,
        args: [],
      }).decision,
      "deny",
      `Expected executable "${exe}" to be denied`
    );
  }

  // Shell injection in args
  for (const badArg of ["test; rm -rf /", "$(whoami)", "`id`", "a | cat /etc/passwd", "../secret"]) {
    assert.equal(
      assessCommandPermission({
        userId: "alice",
        workspaceId: "ws-1",
        executable: "node",
        args: [badArg],
      }).decision,
      "deny",
      `Expected arg "${badArg}" to be denied`
    );
  }

  // Inline code evaluation flags denied
  assert.equal(
    assessCommandPermission({
      userId: "alice",
      workspaceId: "ws-1",
      executable: "node",
      args: ["-e", "process.exit(1)"],
    }).decision,
    "deny"
  );
  assert.equal(
    assessCommandPermission({
      userId: "alice",
      workspaceId: "ws-1",
      executable: "python3",
      args: ["-c", "print(1)"],
    }).decision,
    "deny"
  );
});

test("Phase 4 Sandbox: enforces command approval gate with ownership and single-use consumption", async () => {
  const gate = new CommandApprovalGate();
  const runner = new MockSandboxRunner({ env: ENABLED_ENV, approvalGate: gate });

  const cmd = {
    userId: "alice",
    workspaceId: "ws-1",
    executable: "npm",
    args: ["install", "zod"],
  };

  let approvalId = "";
  await assert.rejects(
    () => runner.execute(cmd),
    (err: unknown) => {
      if (err instanceof SandboxPolicyError && err.code === "APPROVAL_REQUIRED") {
        approvalId = err.approvalId ?? "";
        return true;
      }
      return false;
    }
  );
  assert.ok(approvalId);

  // Cross-user approval resolution denied
  assert.throws(
    () => gate.resolveApproval(approvalId, "bob", "approved"),
    /cross-user/i
  );

  gate.resolveApproval(approvalId, "alice", "approved");

  // Approved command succeeds once
  const res = await runner.execute({ ...cmd, approvalId });
  assert.equal(res.exitCode, 0);

  // Replay of same single-use approvalId is rejected
  await assert.rejects(
    () => runner.execute({ ...cmd, approvalId }),
    (err: unknown) =>
      err instanceof SandboxPolicyError && err.code === "APPROVAL_REQUIRED"
  );
});

test("Phase 4 Sandbox: isolates environment variables and redacts secrets in output", async () => {
  const safeEnv = filterSandboxEnv({
    PATH: "/usr/bin",
    NODE_ENV: "test",
    VAULT_MASTER_KEY: "super-secret-master",
    GEMINI_API_KEY: "AIzaSySecretKey1234567890",
    UPSTASH_REDIS_REST_TOKEN: "redis-secret",
  });

  assert.deepEqual(safeEnv, { PATH: "/usr/bin", NODE_ENV: "test" });

  let observedEnv: Record<string, string> = {};
  const runner = new MockSandboxRunner({
    env: ENABLED_ENV,
    secretsToRedact: ["MY_CUSTOM_SECRET_VALUE"],
    executor: async (_cmd, env) => {
      observedEnv = env;
      return {
        exitCode: 0,
        stdout: "ok MY_CUSTOM_SECRET_VALUE",
        stderr: "warn sk-proj-abcdefghijklmnopqrstuvwxyz",
      };
    },
  });

  const res = await runner.execute({
    userId: "alice",
    workspaceId: "ws-1",
    executable: "node",
    args: ["app.js"],
    env: { NODE_ENV: "production", SECRET_TOKEN: "leak-me" },
  });

  assert.deepEqual(observedEnv, { NODE_ENV: "production" });
  assert.equal(res.stdout.includes("MY_CUSTOM_SECRET_VALUE"), false);
  assert.equal(res.stderr.includes("sk-proj-"), false);
});

test("Phase 4 Sandbox: enforces timeout, AbortSignal cancellation, and output size limits", async () => {
  // Timeout test even if executor ignores AbortSignal
  const slowRunner = new MockSandboxRunner({
    env: ENABLED_ENV,
    executor: () => new Promise(() => {}),
  });

  const timedOutRes = await slowRunner.execute({
    userId: "alice",
    workspaceId: "ws-1",
    executable: "node",
    args: ["slow.js"],
    timeoutMs: 25,
  });
  assert.equal(timedOutRes.timedOut, true);
  assert.equal(timedOutRes.exitCode, 124);

  // Cancellation test
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 15);
  const cancelRes = await slowRunner.execute(
    {
      userId: "alice",
      workspaceId: "ws-1",
      executable: "node",
      args: ["cancel.js"],
      timeoutMs: 5000,
    },
    DEFAULT_SANDBOX_POLICY,
    ac.signal
  );
  assert.equal(cancelRes.cancelled, true);
  assert.equal(cancelRes.exitCode, 130);

  // Output truncation test (both stdout and stderr)
  const noisyRunner = new MockSandboxRunner({
    env: ENABLED_ENV,
    executor: async () => ({
      exitCode: 1,
      stdout: "A".repeat(200),
      stderr: "B".repeat(200),
    }),
  });
  const noisyRes = await noisyRunner.execute(
    {
      userId: "alice",
      workspaceId: "ws-1",
      executable: "node",
      args: ["noisy.js"],
    },
    {
      ...DEFAULT_SANDBOX_POLICY,
      limits: { ...DEFAULT_SANDBOX_POLICY.limits, maxOutputBytes: 50 },
    }
  );
  assert.equal(noisyRes.truncated, true);
  assert.ok(noisyRes.stdout.includes("[TRUNCATED]"));
  assert.ok(noisyRes.stderr.includes("[TRUNCATED]"));
});
