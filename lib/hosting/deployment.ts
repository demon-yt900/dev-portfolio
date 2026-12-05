/**
 * Phase 5: 12-Stage Website Build & Deployment Pipeline.
 *
 * Integrates with Phase 4 `WorkspaceManager` and `MockSandboxRunner` (clearly
 * marked `isMockExecution: true` — does NOT claim real OS container isolation).
 */

import { createHash } from "node:crypto";
import type { MockSandboxRunner } from "../dev-engine/sandbox/runner";
import type { WorkspaceManager } from "../dev-engine/workspace/manager";
import { redactHostingSecrets } from "./security/credentials";
import {
  assertSupportedWebProjectType,
  DEFAULT_HOSTING_SECURITY_POLICY,
  HostingSecurityError,
  validateSafeExternalHostingUrl,
} from "./security/policy";
import type {
  BuildResult,
  DeploymentAdapter,
  DeploymentJob,
  DeploymentLogEntry,
  HostingProject,
  HostingProjectType,
  HostingSecurityPolicy,
  PipelineStage,
} from "./types";

export const PIPELINE_STAGES: PipelineStage[] = [
  "project_validation",
  "framework_detection",
  "dependency_validation",
  "secure_build_preparation",
  "build_execution",
  "build_result_verification",
  "artifact_generation",
  "deployment_approval",
  "deployment_execution",
  "health_verification",
  "live_url_generation",
  "deployment_history_record",
];

export type PipelineLogger = (
  stage: PipelineStage,
  level: DeploymentLogEntry["level"],
  message: string
) => void;

export async function detectFrameworkFromWorkspace(
  workspaceManager: WorkspaceManager,
  userId: string,
  workspaceId: string,
  fallbackType: HostingProjectType
): Promise<HostingProjectType> {
  const files = await workspaceManager.listFiles(userId, workspaceId);
  const paths = new Set(files.map((f) => f.path.toLowerCase()));

  if (
    paths.has("next.config.ts") ||
    paths.has("next.config.mjs") ||
    paths.has("next.config.js")
  ) {
    return "nextjs";
  }
  if (paths.has("package.json")) {
    try {
      const raw = await workspaceManager.readFile(userId, workspaceId, "package.json");
      const pkg = JSON.parse(raw.toString("utf8")) as {
        dependencies?: Record<string, string>;
      };
      const deps = pkg.dependencies ?? {};
      if (deps.next) return "nextjs";
      if (deps.react && (deps.express || deps.fastify || deps.hono)) {
        return "fullstack";
      }
      if (deps.react) return "react";
      if (deps.express || deps.fastify || deps.hono) return "backend_api";
    } catch {
      // Handled in dependency validation stage
    }
  }
  if (paths.has("index.html")) {
    return fallbackType === "static" ? "static" : "html_css_js";
  }
  return fallbackType;
}

export async function runBuildStages(opts: {
  project: HostingProject;
  job: DeploymentJob;
  workspaceManager: WorkspaceManager;
  sandboxRunner: MockSandboxRunner;
  policy?: HostingSecurityPolicy;
  signal: AbortSignal;
  log: PipelineLogger;
  onStage: (stage: PipelineStage) => Promise<void>;
}): Promise<BuildResult> {
  const policy = opts.policy ?? DEFAULT_HOSTING_SECURITY_POLICY;
  const started = Date.now();

  // Stage 1: Project validation
  await opts.onStage("project_validation");
  if (opts.project.status !== "active") {
    throw new HostingSecurityError(
      "CONFLICT",
      `Project "${opts.project.name}" is ${opts.project.status}.`
    );
  }
  assertSupportedWebProjectType(opts.project.projectType);
  await opts.workspaceManager.inspectWorkspace(opts.job.userId, opts.job.workspaceId);
  opts.log("project_validation", "info", "Project & workspace ownership verified.");

  // Stage 2: Framework detection
  await opts.onStage("framework_detection");
  const files = await opts.workspaceManager.listFiles(
    opts.job.userId,
    opts.job.workspaceId
  );
  if (files.length === 0) {
    throw new HostingSecurityError(
      "CONFLICT",
      "Workspace has no files to build or deploy."
    );
  }
  const detectedFramework = await detectFrameworkFromWorkspace(
    opts.workspaceManager,
    opts.job.userId,
    opts.job.workspaceId,
    opts.project.projectType
  );
  opts.log("framework_detection", "info", `Detected framework: ${detectedFramework}`);

  // Stage 3: Dependency validation
  await opts.onStage("dependency_validation");
  const hasPkg = files.some((f) => f.path === "package.json");
  if (hasPkg) {
    const rawPkg = await opts.workspaceManager.readFile(
      opts.job.userId,
      opts.job.workspaceId,
      "package.json"
    );
    try {
      const parsed = JSON.parse(rawPkg.toString("utf8")) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("package.json must be a JSON object.");
      }
    } catch {
      throw new HostingSecurityError(
        "CONFLICT",
        "Invalid package.json in workspace."
      );
    }
  }
  opts.log("dependency_validation", "info", "Dependencies & manifest validated.");

  // Stage 4: Secure build preparation
  await opts.onStage("secure_build_preparation");
  const buildExecutable = hasPkg ? "npm" : "node";
  const buildArgs = hasPkg ? ["run", "build"] : ["--version"];
  opts.log(
    "secure_build_preparation",
    "info",
    `Prepared sandboxed build (${buildExecutable} ${buildArgs.join(" ")}); mockOSIsolation=${opts.sandboxRunner.isMock}.`
  );

  // Stage 5: Build execution
  await opts.onStage("build_execution");
  const sandboxResult = await opts.sandboxRunner.execute(
    {
      userId: opts.job.userId,
      workspaceId: opts.job.workspaceId,
      executable: buildExecutable,
      args: buildArgs,
      timeoutMs: policy.maxBuildTimeoutMs,
    },
    undefined,
    opts.signal
  );

  // Stage 6: Build result verification
  await opts.onStage("build_result_verification");
  if (sandboxResult.cancelled) {
    throw new Error("Build cancelled by user.");
  }
  if (sandboxResult.timedOut) {
    throw new Error(`Build timed out after ${policy.maxBuildTimeoutMs}ms.`);
  }
  if (sandboxResult.exitCode !== 0) {
    const safeErr = redactHostingSecrets(
      sandboxResult.stderr || `Build failed with exit code ${sandboxResult.exitCode}.`
    );
    return {
      success: false,
      frameworkDetected: detectedFramework,
      artifactCount: 0,
      artifactBytes: 0,
      artifactChecksumSha256: "",
      durationMs: Date.now() - started,
      exitCode: sandboxResult.exitCode,
      error: safeErr,
      isMockExecution: opts.sandboxRunner.isMock,
    };
  }
  opts.log("build_result_verification", "info", "Build exited with code 0.");

  // Stage 7: Artifact generation
  await opts.onStage("artifact_generation");
  const hash = createHash("sha256");
  let totalBytes = 0;
  for (const f of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    totalBytes += f.sizeBytes;
    if (totalBytes > policy.maxArtifactBytes) {
      throw new HostingSecurityError(
        "QUOTA_EXCEEDED",
        `Build artifacts exceed ${policy.maxArtifactBytes} bytes.`
      );
    }
    hash.update(`${f.path}:${f.sha256}:${f.sizeBytes}\n`, "utf8");
  }
  const checksum = hash.digest("hex");
  opts.log(
    "artifact_generation",
    "info",
    `Generated ${files.length} artifact(s) (${totalBytes} bytes, sha256=${checksum.slice(0, 12)}...).`
  );

  return {
    success: true,
    frameworkDetected: detectedFramework,
    artifactCount: files.length,
    artifactBytes: totalBytes,
    artifactChecksumSha256: checksum,
    durationMs: Date.now() - started,
    exitCode: 0,
    isMockExecution: opts.sandboxRunner.isMock,
  };
}

export async function runPublishStages(opts: {
  project: HostingProject;
  job: DeploymentJob;
  buildResult: BuildResult;
  adapter: DeploymentAdapter;
  decryptedToken?: string;
  signal: AbortSignal;
  log: PipelineLogger;
  onStage: (stage: PipelineStage) => Promise<void>;
}): Promise<{ providerDeploymentId: string; liveUrl: string }> {
  // Stage 9: Deployment execution
  await opts.onStage("deployment_execution");
  const deployed = await opts.adapter.deploy({
    project: opts.project,
    deployment: opts.job,
    buildResult: opts.buildResult,
    decryptedToken: opts.decryptedToken,
    signal: opts.signal,
  });
  opts.log(
    "deployment_execution",
    "info",
    `Published to ${opts.adapter.provider.displayName} (id=${deployed.providerDeploymentId}).`
  );

  // Stage 10: Health verification
  await opts.onStage("health_verification");
  await validateSafeExternalHostingUrl(deployed.liveUrl, {
    skipDnsResolution: opts.adapter.provider.isMock,
  });
  const healthy = opts.adapter.verifyHealth
    ? await opts.adapter.verifyHealth(deployed.liveUrl)
    : deployed.healthOk;
  if (!healthy) {
    throw new Error(`Health verification failed for ${deployed.liveUrl}`);
  }
  opts.log("health_verification", "info", "Deployment health check passed.");

  // Stage 11: Live URL generation
  await opts.onStage("live_url_generation");
  opts.log("live_url_generation", "info", `Live URL ready: ${deployed.liveUrl}`);

  return {
    providerDeploymentId: deployed.providerDeploymentId,
    liveUrl: deployed.liveUrl,
  };
}
