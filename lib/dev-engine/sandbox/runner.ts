/**
 * Command Approval Gate & Mock Sandbox Runner (Phase 4).
 *
 * IMPORTANT: `MockSandboxRunner` is strictly for local unit testing and policy
 * verification. It is NOT a real Linux container sandbox; production execution
 * runs inside hardened Cloud Run Gen 2 gVisor containers.
 */

import { randomUUID } from "node:crypto";
import { assertDevEngineEnabled } from "../feature-flag";
import { redactDevSecrets } from "../vault";
import {
  assessCommandPermission,
  commandSignature,
  DEFAULT_SANDBOX_POLICY,
  filterSandboxEnv,
} from "./policy";
import type {
  PendingCommandApproval,
  SandboxCommand,
  SandboxPolicy,
  SandboxResult,
  SandboxRunner,
} from "./types";

export class SandboxPolicyError extends Error {
  readonly code: "DENIED" | "APPROVAL_REQUIRED" | "TIMEOUT" | "CANCELLED";
  readonly approvalId?: string;

  constructor(
    code: SandboxPolicyError["code"],
    message: string,
    approvalId?: string
  ) {
    super(message);
    this.name = "SandboxPolicyError";
    this.code = code;
    this.approvalId = approvalId;
  }
}

export class CommandApprovalGate {
  private readonly approvals = new Map<string, PendingCommandApproval>();
  private readonly consumedIds = new Set<string>();

  requestApproval(
    cmd: SandboxCommand,
    reason: string,
    ttlMs = 10 * 60 * 1000,
    now = Date.now()
  ): PendingCommandApproval {
    const rec: PendingCommandApproval = {
      id: randomUUID(),
      userId: cmd.userId.trim(),
      workspaceId: cmd.workspaceId,
      commandSignature: commandSignature(cmd),
      reason,
      status: "pending",
      createdAt: now,
      expiresAt: now + ttlMs,
    };
    this.approvals.set(rec.id, rec);
    return { ...rec };
  }

  resolveApproval(
    approvalId: string,
    userId: string,
    decision: "approved" | "rejected",
    now = Date.now()
  ): PendingCommandApproval {
    const rec = this.approvals.get(approvalId);
    if (!rec) throw new Error("Approval request not found.");
    if (rec.userId !== userId.trim()) {
      throw new Error("Forbidden: cross-user command approval denied.");
    }
    if (now >= rec.expiresAt) {
      throw new Error("Command approval request has expired.");
    }
    rec.status = decision;
    return { ...rec };
  }

  verifyApproved(cmd: SandboxCommand, now = Date.now()): boolean {
    if (!cmd.approvalId) return false;
    if (this.consumedIds.has(cmd.approvalId)) return false;
    const rec = this.approvals.get(cmd.approvalId);
    if (!rec) return false;
    if (rec.userId !== cmd.userId.trim()) return false;
    if (rec.workspaceId !== cmd.workspaceId) return false;
    if (rec.status !== "approved" || now >= rec.expiresAt) return false;
    return rec.commandSignature === commandSignature(cmd);
  }

  consumeApproved(cmd: SandboxCommand, now = Date.now()): boolean {
    if (!this.verifyApproved(cmd, now) || !cmd.approvalId) return false;
    this.consumedIds.add(cmd.approvalId);
    return true;
  }
}

export type MockExecutorFn = (
  cmd: SandboxCommand,
  safeEnv: Record<string, string>,
  signal: AbortSignal
) => Promise<{ exitCode: number; stdout: string; stderr: string }>;

export class MockSandboxRunner implements SandboxRunner {
  readonly isMock = true;
  private readonly env: Record<string, string | undefined>;
  private readonly approvalGate: CommandApprovalGate;
  private readonly executor: MockExecutorFn;
  private readonly secretsToRedact: string[];

  constructor(opts: {
    env?: Record<string, string | undefined>;
    approvalGate?: CommandApprovalGate;
    executor?: MockExecutorFn;
    secretsToRedact?: string[];
  } = {}) {
    this.env = opts.env || process.env;
    this.approvalGate = opts.approvalGate || new CommandApprovalGate();
    this.secretsToRedact = opts.secretsToRedact || [];
    this.executor =
      opts.executor ||
      (async (cmd) => ({
        exitCode: 0,
        stdout: `[mock] executed ${cmd.executable} ${cmd.args.join(" ")}`.trim(),
        stderr: "",
      }));
  }

  getGate(): CommandApprovalGate {
    return this.approvalGate;
  }

  async execute(
    cmd: SandboxCommand,
    policy: SandboxPolicy = DEFAULT_SANDBOX_POLICY,
    externalSignal?: AbortSignal
  ): Promise<SandboxResult> {
    assertDevEngineEnabled(this.env);

    const assessment = assessCommandPermission(cmd, policy);
    if (assessment.decision === "deny") {
      throw new SandboxPolicyError("DENIED", assessment.reason);
    }
    if (
      assessment.decision === "require_approval" &&
      !this.approvalGate.consumeApproved(cmd)
    ) {
      const pending = this.approvalGate.requestApproval(cmd, assessment.reason);
      throw new SandboxPolicyError(
        "APPROVAL_REQUIRED",
        assessment.reason,
        pending.id
      );
    }

    const safeEnv = filterSandboxEnv(cmd.env, policy);
    const requestedTimeout =
      typeof cmd.timeoutMs === "number" &&
      Number.isFinite(cmd.timeoutMs) &&
      cmd.timeoutMs > 0
        ? cmd.timeoutMs
        : policy.limits.timeoutMs;
    const timeoutMs = Math.max(
      1,
      Math.min(requestedTimeout, policy.limits.timeoutMs)
    );
    const controller = new AbortController();
    let timedOut = false;
    let cancelled = false;

    const onAbort = () => {
      cancelled = true;
      controller.abort();
    };
    if (externalSignal) {
      if (externalSignal.aborted) {
        onAbort();
      } else {
        externalSignal.addEventListener("abort", onAbort, { once: true });
      }
    }

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const started = Date.now();
    try {
      if (cancelled) {
        return {
          exitCode: 130,
          stdout: "",
          stderr: "Command cancelled before execution.",
          truncated: false,
          timedOut: false,
          cancelled: true,
          durationMs: Date.now() - started,
          limitsApplied: policy.limits,
        };
      }

      const abortPromise = new Promise<never>((_, reject) => {
        if (controller.signal.aborted) {
          reject(new Error("Command aborted."));
          return;
        }
        controller.signal.addEventListener(
          "abort",
          () => reject(new Error("Command aborted.")),
          { once: true }
        );
      });

      const raw = await Promise.race([
        this.executor(cmd, safeEnv, controller.signal),
        abortPromise,
      ]);
      const maxOut = policy.limits.maxOutputBytes;
      const safeOut = redactDevSecrets(raw.stdout, this.secretsToRedact);
      const safeErr = redactDevSecrets(raw.stderr, this.secretsToRedact);
      const outBuf = Buffer.from(safeOut, "utf8");
      const errBuf = Buffer.from(safeErr, "utf8");
      const outTruncated = outBuf.byteLength > maxOut;
      const errTruncated = errBuf.byteLength > maxOut;
      const truncated = outTruncated || errTruncated;

      return {
        exitCode: raw.exitCode,
        stdout: outTruncated
          ? `${outBuf.subarray(0, maxOut).toString("utf8")}\n...[TRUNCATED]`
          : safeOut,
        stderr: errTruncated
          ? `${errBuf.subarray(0, maxOut).toString("utf8")}\n...[TRUNCATED]`
          : safeErr,
        truncated,
        timedOut: false,
        cancelled: false,
        durationMs: Date.now() - started,
        limitsApplied: policy.limits,
      };
    } catch (err) {
      if (timedOut) {
        return {
          exitCode: 124,
          stdout: "",
          stderr: `Command timed out after ${timeoutMs}ms.`,
          truncated: false,
          timedOut: true,
          cancelled: false,
          durationMs: Date.now() - started,
          limitsApplied: policy.limits,
        };
      }
      if (cancelled) {
        return {
          exitCode: 130,
          stdout: "",
          stderr: "Command cancelled.",
          truncated: false,
          timedOut: false,
          cancelled: true,
          durationMs: Date.now() - started,
          limitsApplied: policy.limits,
        };
      }
      throw err;
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onAbort);
    }
  }
}
