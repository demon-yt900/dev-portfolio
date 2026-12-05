/**
 * Phase 4: Controlled Sandbox Execution & Permission Gate Types
 */

export type SandboxResourceLimits = {
  cpuCores: number;
  memoryMb: number;
  diskMb: number;
  maxProcesses: number;
  timeoutMs: number;
  maxOutputBytes: number;
};

export type SandboxPolicy = {
  allowedExecutables: string[];
  deniedExecutables: string[];
  allowedEnvVars: string[];
  allowNetwork: boolean;
  requireApprovalForRisky: boolean;
  limits: SandboxResourceLimits;
};

export type SandboxCommand = {
  userId: string;
  workspaceId: string;
  executable: string;
  args: string[];
  cwdRelative?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  approvalId?: string;
};

export type SandboxResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
  cancelled: boolean;
  durationMs: number;
  limitsApplied: SandboxResourceLimits;
};

export type CommandRiskDecision = "allow" | "require_approval" | "deny";

export type CommandRiskAssessment = {
  decision: CommandRiskDecision;
  riskLevel: "low" | "medium" | "high" | "critical";
  reason: string;
};

export type PendingCommandApproval = {
  id: string;
  userId: string;
  workspaceId: string;
  commandSignature: string;
  reason: string;
  status: "pending" | "approved" | "rejected";
  createdAt: number;
  expiresAt: number;
};

export interface SandboxRunner {
  readonly isMock: boolean;
  execute(
    cmd: SandboxCommand,
    policy?: SandboxPolicy,
    signal?: AbortSignal
  ): Promise<SandboxResult>;
}
