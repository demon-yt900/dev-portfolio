/**
 * Sandbox Command Policy, Shell-Injection Guard, Env Allowlist & Cloud Run Spec.
 */

import { createHash } from "node:crypto";
import { validateWorkspaceRelativePath } from "../workspace/path-guard";
import type {
  CommandRiskAssessment,
  SandboxCommand,
  SandboxPolicy,
  SandboxResourceLimits,
} from "./types";

export const DEFAULT_SANDBOX_LIMITS: SandboxResourceLimits = {
  cpuCores: 1,
  memoryMb: 1024,
  diskMb: 512,
  maxProcesses: 32,
  timeoutMs: 60_000,
  maxOutputBytes: 64 * 1024,
};

export const DEFAULT_SANDBOX_POLICY: SandboxPolicy = {
  allowedExecutables: [
    "node",
    "npm",
    "npx",
    "tsc",
    "vitest",
    "jest",
    "python3",
    "pytest",
    "go",
    "cargo",
    "gradle",
  ],
  deniedExecutables: [
    "sh",
    "bash",
    "zsh",
    "dash",
    "ash",
    "powershell",
    "cmd",
    "rm",
    "rmdir",
    "dd",
    "mkfs",
    "mount",
    "umount",
    "sudo",
    "su",
    "chmod",
    "chown",
    "curl",
    "wget",
    "nc",
    "ncat",
    "ssh",
    "scp",
    "docker",
    "podman",
    "kubectl",
    "apt",
    "apt-get",
    "apk",
    "yum",
    "dnf",
    "env",
    "printenv",
  ],
  allowedEnvVars: ["PATH", "NODE_ENV", "HOME", "LANG", "CI"],
  allowNetwork: false,
  requireApprovalForRisky: true,
  limits: DEFAULT_SANDBOX_LIMITS,
};

/**
 * Production Cloud Run Gen 2 Worker Container Hardening Specification.
 * Enforced in Phase 8 container deployment manifests.
 */
export const CLOUD_RUN_SANDBOX_HARDENING_SPEC = {
  executionEnvironment: "gen2-gvisor",
  runAsNonRoot: true,
  uid: 10001,
  gid: 10001,
  privileged: false,
  dockerSocketMounted: false,
  hostFilesystemMounted: false,
  dropCapabilities: ["ALL"],
  allowPrivilegeEscalation: false,
  networkEgress: "deny_by_default_vpc_connector",
  workspaceRoot: "/workspaces",
} as const;

const SHELL_META_REGEX = /[;|&`><$\n\r\0]/;

const RISKY_SUBCOMMANDS: RegExp[] = [
  /^(npm|pnpm|yarn)\s+(install|i|add|publish|exec)\b/i,
  /^npx\b/i,
  /^gradle\s+(publish|clean)\b/i,
  /^cargo\s+(install|publish)\b/i,
];

const DESTRUCTIVE_ARG_PATTERNS: RegExp[] = [
  /(^|\s)-rf(\s|$)/i,
  /--no-preserve-root/i,
  /--force\b/i,
  /-g\b|--global\b/i,
  /\/etc\/|\/proc\/|\/sys\/|\/var\/run\/docker\.sock/i,
  /\.\.[/\\]/,
];

const INLINE_EVAL_FLAGS_BY_EXE: Record<string, Set<string>> = {
  node: new Set(["-e", "--eval", "-p", "--print", "-r", "--require"]),
  python3: new Set(["-c"]),
};

export function commandSignature(cmd: SandboxCommand): string {
  const payload = JSON.stringify({
    executable: cmd.executable.trim().toLowerCase(),
    args: cmd.args,
    cwdRelative: cmd.cwdRelative || "",
  });
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

export function assessCommandPermission(
  cmd: SandboxCommand,
  policy: SandboxPolicy = DEFAULT_SANDBOX_POLICY
): CommandRiskAssessment {
  const exe = (cmd.executable || "").trim();
  if (!exe) {
    return { decision: "deny", riskLevel: "critical", reason: "Empty executable." };
  }
  if (exe.includes("/") || exe.includes("\\")) {
    return {
      decision: "deny",
      riskLevel: "critical",
      reason: "Path-qualified executables are prohibited; use allowlisted command names only.",
    };
  }
  if (SHELL_META_REGEX.test(exe)) {
    return {
      decision: "deny",
      riskLevel: "critical",
      reason: "Shell metacharacters in executable are prohibited.",
    };
  }

  const lowerExe = exe.toLowerCase();
  if (policy.deniedExecutables.includes(lowerExe)) {
    return {
      decision: "deny",
      riskLevel: "critical",
      reason: `Executable "${exe}" is explicitly denied by sandbox policy.`,
    };
  }
  if (!policy.allowedExecutables.includes(lowerExe)) {
    return {
      decision: "deny",
      riskLevel: "high",
      reason: `Executable "${exe}" is not in the sandbox allowlist.`,
    };
  }

  if (cmd.cwdRelative) {
    try {
      validateWorkspaceRelativePath(cmd.cwdRelative);
    } catch (err) {
      return {
        decision: "deny",
        riskLevel: "critical",
        reason: err instanceof Error ? err.message : "Invalid working directory.",
      };
    }
  }

  for (const arg of cmd.args) {
    if (typeof arg !== "string") {
      return { decision: "deny", riskLevel: "high", reason: "Non-string command argument." };
    }
    if (SHELL_META_REGEX.test(arg)) {
      return {
        decision: "deny",
        riskLevel: "critical",
        reason: "Shell injection characters in command arguments are prohibited.",
      };
    }
    if (DESTRUCTIVE_ARG_PATTERNS.some((rx) => rx.test(arg))) {
      return {
        decision: "deny",
        riskLevel: "critical",
        reason: `Dangerous or out-of-workspace argument "${arg}" is denied.`,
      };
    }
    const inlineFlags = INLINE_EVAL_FLAGS_BY_EXE[lowerExe];
    const flagKey = arg.split("=")[0].toLowerCase();
    if (inlineFlags?.has(flagKey)) {
      return {
        decision: "deny",
        riskLevel: "high",
        reason: `Inline code evaluation or preload flag "${flagKey}" for "${lowerExe}" is denied.`,
      };
    }
  }

  const fullLine = `${lowerExe} ${cmd.args.join(" ")}`.trim();
  if (
    policy.requireApprovalForRisky &&
    RISKY_SUBCOMMANDS.some((rx) => rx.test(fullLine))
  ) {
    return {
      decision: "require_approval",
      riskLevel: "medium",
      reason: `Operation "${fullLine}" requires explicit user approval before execution.`,
    };
  }

  return {
    decision: "allow",
    riskLevel: "low",
    reason: "Command satisfies sandbox allowlist policy.",
  };
}

/**
 * Filters environment variables through an explicit allowlist so host secrets
 * (API keys, VAULT_MASTER_KEY, Redis tokens) never leak into sandbox processes.
 */
export function filterSandboxEnv(
  rawEnv: Record<string, string | undefined> | undefined,
  policy: SandboxPolicy = DEFAULT_SANDBOX_POLICY
): Record<string, string> {
  const safe: Record<string, string> = {};
  if (!rawEnv) return safe;
  const allowSet = new Set(policy.allowedEnvVars);
  for (const [key, val] of Object.entries(rawEnv)) {
    if (allowSet.has(key) && typeof val === "string") {
      safe[key] = val;
    }
  }
  return safe;
}
