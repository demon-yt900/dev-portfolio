/**
 * Phase 5: BYO AI Deployment & Hosting Manager.
 *
 * Enforces:
 * - `HOSTING_ENGINE_ENABLED=true` feature flag gate.
 * - Strict `userId` ownership on projects, deployments, providers, and rollbacks.
 * - Deployment idempotency scoped by `(userId, projectId, idempotencyKey)`.
 * - Explicit user approval before publishing (`awaiting_approval` -> `live`).
 * - Hosting fair-use quotas & usage tracking.
 * - Encrypted provider credentials with secret redaction.
 */

import { randomUUID } from "node:crypto";
import type { MockSandboxRunner } from "../dev-engine/sandbox/runner";
import type { WorkspaceManager } from "../dev-engine/workspace/manager";
import { runBuildStages, runPublishStages } from "./deployment";
import { assertHostingEngineEnabled } from "./feature-flag";
import { HostingProviderRegistry } from "./providers/registry";
import {
  decryptProviderCredential,
  encryptProviderCredential,
  redactHostingSecrets,
  toPublicProviderConnection,
} from "./security/credentials";
import {
  assertSupportedWebProjectType,
  DEFAULT_HOSTING_SECURITY_POLICY,
  HostingSecurityError,
  validateHostingSubdomain,
} from "./security/policy";
import type { HostingStorage } from "./storage/store";
import type {
  DeploymentJob,
  DeploymentLogEntry,
  DeploymentLogs,
  HostingAuditEvent,
  HostingProject,
  HostingProjectType,
  HostingProviderId,
  HostingQuota,
  HostingSecurityPolicy,
  HostingUsage,
  PipelineStage,
  PublicProviderConnection,
} from "./types";
import {
  DEFAULT_FREE_HOSTING_QUOTA,
  HostingUsageTracker,
} from "./usage/quota";

export class DeploymentManager {
  readonly storage: HostingStorage;
  readonly registry: HostingProviderRegistry;
  readonly usageTracker: HostingUsageTracker;
  private readonly workspaceManager: WorkspaceManager;
  private readonly sandboxRunner: MockSandboxRunner;
  private readonly env: Record<string, string | undefined>;
  private readonly policy: HostingSecurityPolicy;
  private readonly activeControllers = new Map<string, AbortController>();

  constructor(opts: {
    storage: HostingStorage;
    workspaceManager: WorkspaceManager;
    sandboxRunner: MockSandboxRunner;
    registry?: HostingProviderRegistry;
    quota?: HostingQuota;
    policy?: HostingSecurityPolicy;
    env?: Record<string, string | undefined>;
  }) {
    this.storage = opts.storage;
    this.workspaceManager = opts.workspaceManager;
    this.sandboxRunner = opts.sandboxRunner;
    this.registry = opts.registry ?? new HostingProviderRegistry();
    this.usageTracker = new HostingUsageTracker(
      opts.storage.usage,
      opts.quota ?? DEFAULT_FREE_HOSTING_QUOTA
    );
    this.policy = opts.policy ?? DEFAULT_HOSTING_SECURITY_POLICY;
    this.env = opts.env ?? process.env;
  }

  private assertEnabled(): void {
    assertHostingEngineEnabled(this.env);
  }

  private recordAudit(event: HostingAuditEvent): void {
    this.storage.auditEvents.push(event);
  }

  private async requireOwnedProject(
    userId: string,
    projectId: string
  ): Promise<HostingProject> {
    const uid = userId.trim();
    const project = await this.storage.projects.getById(projectId);
    if (!project || project.status === "deleted") {
      throw new HostingSecurityError("NOT_FOUND", "Hosting project not found.");
    }
    if (project.userId !== uid) {
      throw new HostingSecurityError(
        "FORBIDDEN",
        "Forbidden: cross-user hosting project access denied."
      );
    }
    return project;
  }

  private async requireOwnedDeployment(
    userId: string,
    deploymentId: string
  ): Promise<DeploymentJob> {
    const uid = userId.trim();
    const job = await this.storage.deployments.getById(deploymentId);
    if (!job) {
      throw new HostingSecurityError("NOT_FOUND", "Deployment not found.");
    }
    if (job.userId !== uid) {
      throw new HostingSecurityError(
        "FORBIDDEN",
        "Forbidden: cross-user deployment access denied."
      );
    }
    return job;
  }

  async connectProvider(input: {
    userId: string;
    providerId: Exclude<HostingProviderId, "byoai">;
    label: string;
    token: string;
  }): Promise<PublicProviderConnection> {
    this.assertEnabled();
    const conn = encryptProviderCredential({
      userId: input.userId,
      providerId: input.providerId,
      label: input.label,
      plaintextToken: input.token,
      isMock: this.registry.getAdapter(input.providerId).provider.isMock,
      env: this.env,
    });
    await this.storage.providers.save(conn);
    this.recordAudit({
      eventType: "provider_connected",
      userId: conn.userId,
      resourceId: conn.id,
      timestamp: conn.createdAt,
      details: { providerId: conn.providerId, tokenHint: conn.tokenHint },
    });
    return toPublicProviderConnection(conn);
  }

  async listProvidersForUser(userId: string): Promise<PublicProviderConnection[]> {
    this.assertEnabled();
    const list = await this.storage.providers.listByUser(userId.trim());
    return list.map(toPublicProviderConnection);
  }

  async disconnectProvider(
    userId: string,
    connectionId: string,
    reason: "disconnected" | "revoked" = "disconnected"
  ): Promise<PublicProviderConnection> {
    this.assertEnabled();
    const conn = await this.storage.providers.getById(connectionId);
    if (!conn) {
      throw new HostingSecurityError("NOT_FOUND", "Provider connection not found.");
    }
    if (conn.userId !== userId.trim()) {
      throw new HostingSecurityError(
        "FORBIDDEN",
        "Forbidden: cross-user provider connection access denied."
      );
    }
    conn.status = reason;
    conn.updatedAt = Date.now();
    await this.storage.providers.save(conn);
    this.recordAudit({
      eventType: reason === "revoked" ? "provider_revoked" : "provider_disconnected",
      userId: conn.userId,
      resourceId: conn.id,
      timestamp: conn.updatedAt,
      details: { providerId: conn.providerId },
    });
    return toPublicProviderConnection(conn);
  }

  async createProject(input: {
    userId: string;
    workspaceId: string;
    name: string;
    subdomain: string;
    projectType: HostingProjectType;
    providerId?: HostingProviderId;
    providerConnectionId?: string;
  }): Promise<HostingProject> {
    this.assertEnabled();
    const userId = input.userId.trim();
    if (!userId) {
      throw new HostingSecurityError("FORBIDDEN", "Authenticated userId is required.");
    }

    await this.workspaceManager.inspectWorkspace(userId, input.workspaceId);
    await this.usageTracker.assertCanCreateWebsite(userId);

    const safeType = assertSupportedWebProjectType(input.projectType);
    const safeSubdomain = validateHostingSubdomain(input.subdomain);
    const existingSub = await this.storage.projects.findBySubdomain(safeSubdomain);
    if (existingSub) {
      throw new HostingSecurityError(
        "CONFLICT",
        `Subdomain "${safeSubdomain}.byoai.com" is already in use.`
      );
    }

    const providerId: HostingProviderId = input.providerId ?? "byoai";
    this.registry.getAdapter(providerId);

    if (providerId !== "byoai") {
      if (!input.providerConnectionId) {
        throw new HostingSecurityError(
          "CREDENTIAL_ERROR",
          `External provider "${providerId}" requires a connected providerConnectionId.`
        );
      }
      const conn = await this.storage.providers.getById(input.providerConnectionId);
      if (!conn || conn.userId !== userId || conn.providerId !== providerId) {
        throw new HostingSecurityError(
          "FORBIDDEN",
          "Provider connection not found or not owned by user."
        );
      }
      if (conn.status !== "connected") {
        throw new HostingSecurityError(
          "CREDENTIAL_ERROR",
          `Provider connection is ${conn.status}.`
        );
      }
    }

    const now = Date.now();
    const project: HostingProject = {
      id: randomUUID(),
      userId,
      workspaceId: input.workspaceId,
      name: input.name.trim().slice(0, 64) || "Untitled Website",
      subdomain: safeSubdomain,
      projectType: safeType,
      providerId,
      providerConnectionId: input.providerConnectionId,
      planTier: "free",
      customDomains: [],
      status: "active",
      createdAt: now,
      updatedAt: now,
    };

    await this.storage.projects.save(project);
    await this.usageTracker.recordWebsiteCountDelta(userId, 1, now);
    this.recordAudit({
      eventType: "project_created",
      userId,
      resourceId: project.id,
      timestamp: now,
      details: { subdomain: safeSubdomain, providerId, projectType: safeType },
    });
    return project;
  }

  async listProjects(userId: string): Promise<HostingProject[]> {
    this.assertEnabled();
    return this.storage.projects.listByUser(userId.trim());
  }

  async getProject(userId: string, projectId: string): Promise<HostingProject> {
    this.assertEnabled();
    return this.requireOwnedProject(userId, projectId);
  }

  async deleteProject(userId: string, projectId: string): Promise<void> {
    this.assertEnabled();
    const project = await this.requireOwnedProject(userId, projectId);
    project.status = "deleted";
    project.updatedAt = Date.now();
    await this.storage.projects.save(project);
    await this.usageTracker.recordWebsiteCountDelta(project.userId, -1, project.updatedAt);
    this.recordAudit({
      eventType: "project_deleted",
      userId: project.userId,
      resourceId: project.id,
      timestamp: project.updatedAt,
      details: { subdomain: project.subdomain },
    });
  }

  async startDeployment(input: {
    userId: string;
    projectId: string;
    idempotencyKey: string;
    autoApprove?: boolean;
  }): Promise<DeploymentJob> {
    this.assertEnabled();
    const userId = input.userId.trim();
    const idempotencyKey = input.idempotencyKey.trim();
    if (!idempotencyKey) {
      throw new HostingSecurityError(
        "CONFLICT",
        "Deployment idempotencyKey must be non-empty."
      );
    }

    const project = await this.requireOwnedProject(userId, input.projectId);
    const existing = await this.storage.deployments.findByIdempotency(
      userId,
      project.id,
      idempotencyKey
    );
    if (existing) {
      return existing;
    }

    await this.usageTracker.assertCanDeploy(userId);

    const adapter = this.registry.getAdapter(project.providerId);
    const now = Date.now();
    const job: DeploymentJob = {
      id: randomUUID(),
      userId,
      projectId: project.id,
      workspaceId: project.workspaceId,
      providerId: project.providerId,
      idempotencyKey,
      status: "building",
      currentStage: "project_validation",
      completedStages: [],
      approvedByUser: Boolean(input.autoApprove) && !this.policy.requireApprovalBeforePublish,
      isMock: adapter.provider.isMock || this.sandboxRunner.isMock,
      createdAt: now,
      updatedAt: now,
    };

    const logs: DeploymentLogEntry[] = [];
    const appendLog = (
      stage: PipelineStage,
      level: DeploymentLogEntry["level"],
      message: string
    ) => {
      if (logs.length >= this.policy.maxLogEntriesPerDeployment) return;
      logs.push({
        timestamp: Date.now(),
        stage,
        level,
        message: redactHostingSecrets(message),
      });
    };

    const controller = new AbortController();
    this.activeControllers.set(job.id, controller);
    await this.storage.deployments.save(job);
    this.recordAudit({
      eventType: "deployment_started",
      userId,
      resourceId: job.id,
      timestamp: now,
      details: { projectId: project.id, providerId: project.providerId },
    });

    try {
      const buildResult = await runBuildStages({
        project,
        job,
        workspaceManager: this.workspaceManager,
        sandboxRunner: this.sandboxRunner,
        policy: this.policy,
        signal: controller.signal,
        log: appendLog,
        onStage: async (stage) => {
          job.currentStage = stage;
          if (!job.completedStages.includes(stage)) {
            job.completedStages.push(stage);
          }
          job.updatedAt = Date.now();
          await this.storage.deployments.save(job);
        },
      });

      job.buildResult = buildResult;
      if (!buildResult.success) {
        job.status = "failed";
        job.error = buildResult.error || "Build failed.";
        job.completedAt = Date.now();
        job.updatedAt = job.completedAt;
        appendLog("build_result_verification", "error", job.error);
        await this.storage.deployments.save(job);
        await this.storage.deployments.saveLogs({ deploymentId: job.id, entries: logs });
        this.recordAudit({
          eventType: "deployment_failed",
          userId,
          resourceId: job.id,
          timestamp: job.completedAt,
          details: { reason: job.error },
        });
        return job;
      }

      // Stage 8: Deployment approval gate
      job.currentStage = "deployment_approval";
      if (!job.completedStages.includes("deployment_approval")) {
        job.completedStages.push("deployment_approval");
      }
      if (this.policy.requireApprovalBeforePublish && !input.autoApprove) {
        job.status = "awaiting_approval";
        job.updatedAt = Date.now();
        appendLog(
          "deployment_approval",
          "info",
          "Build verified. Awaiting explicit user approval before publishing."
        );
        await this.storage.deployments.save(job);
        await this.storage.deployments.saveLogs({ deploymentId: job.id, entries: logs });
        return job;
      }

      job.approvedByUser = true;
      job.approvedAt = Date.now();
      await this.storage.deployments.save(job);
      await this.storage.deployments.saveLogs({ deploymentId: job.id, entries: logs });

      return await this.finalizePublish(job, project, logs, controller.signal);
    } catch (err) {
      const cancelled = controller.signal.aborted;
      const safeErr = redactHostingSecrets(
        err instanceof Error ? err.message : "Deployment pipeline error."
      );
      job.status = cancelled ? "cancelled" : "failed";
      job.error = safeErr;
      job.completedAt = Date.now();
      job.updatedAt = job.completedAt;
      appendLog(job.currentStage, "error", safeErr);
      await this.storage.deployments.save(job);
      await this.storage.deployments.saveLogs({ deploymentId: job.id, entries: logs });
      this.recordAudit({
        eventType: cancelled ? "deployment_cancelled" : "deployment_failed",
        userId,
        resourceId: job.id,
        timestamp: job.completedAt,
        details: { reason: safeErr },
      });
      return job;
    } finally {
      this.activeControllers.delete(job.id);
    }
  }

  async approveAndPublishDeployment(
    userId: string,
    deploymentId: string
  ): Promise<DeploymentJob> {
    this.assertEnabled();
    const job = await this.requireOwnedDeployment(userId, deploymentId);
    if (job.status !== "awaiting_approval") {
      throw new HostingSecurityError(
        "CONFLICT",
        `Deployment is "${job.status}", not awaiting_approval.`
      );
    }
    const project = await this.requireOwnedProject(userId, job.projectId);
    const existingLogs = (await this.storage.deployments.getLogs(job.id))?.entries ?? [];

    job.approvedByUser = true;
    job.approvedAt = Date.now();
    job.status = "deploying";
    job.updatedAt = job.approvedAt;
    await this.storage.deployments.save(job);
    this.recordAudit({
      eventType: "deployment_approved",
      userId: job.userId,
      resourceId: job.id,
      timestamp: job.approvedAt,
      details: { projectId: project.id },
    });

    const controller = new AbortController();
    this.activeControllers.set(job.id, controller);
    try {
      return await this.finalizePublish(job, project, existingLogs, controller.signal);
    } finally {
      this.activeControllers.delete(job.id);
    }
  }

  private async finalizePublish(
    job: DeploymentJob,
    project: HostingProject,
    logs: DeploymentLogEntry[],
    signal: AbortSignal
  ): Promise<DeploymentJob> {
    const adapter = this.registry.getAdapter(project.providerId);
    const appendLog = (
      stage: PipelineStage,
      level: DeploymentLogEntry["level"],
      message: string
    ) => {
      if (logs.length >= this.policy.maxLogEntriesPerDeployment) return;
      logs.push({
        timestamp: Date.now(),
        stage,
        level,
        message: redactHostingSecrets(message),
      });
    };

    let decryptedToken: string | undefined;
    try {
      if (project.providerId !== "byoai") {
        if (!project.providerConnectionId) {
          throw new HostingSecurityError(
            "CREDENTIAL_ERROR",
            "Missing provider connection."
          );
        }
        const conn = await this.storage.providers.getById(project.providerConnectionId);
        if (!conn) {
          throw new HostingSecurityError("CREDENTIAL_ERROR", "Provider connection not found.");
        }
        decryptedToken = decryptProviderCredential(conn, job.userId, this.env);
      }

      if (!job.buildResult) {
        throw new Error("Missing build result.");
      }
      const published = await runPublishStages({
        project,
        job,
        buildResult: job.buildResult,
        adapter,
        decryptedToken,
        signal,
        log: appendLog,
        onStage: async (stage) => {
          job.currentStage = stage;
          if (!job.completedStages.includes(stage)) {
            job.completedStages.push(stage);
          }
          job.status = stage === "health_verification" ? "verifying_health" : "deploying";
          job.updatedAt = Date.now();
          await this.storage.deployments.save(job);
        },
      });

      // Stage 12: Deployment history record & usage accounting
      job.currentStage = "deployment_history_record";
      if (!job.completedStages.includes("deployment_history_record")) {
        job.completedStages.push("deployment_history_record");
      }
      job.providerDeploymentId = published.providerDeploymentId;
      job.liveUrl = published.liveUrl;
      job.status = "live";
      job.completedAt = Date.now();
      job.updatedAt = job.completedAt;

      await this.usageTracker.recordDeploymentUsage(job.userId, {
        artifactBytes: job.buildResult.artifactBytes,
        buildDurationMs: job.buildResult.durationMs,
        now: job.completedAt,
      });

      project.activeDeploymentId = job.id;
      project.liveUrl = published.liveUrl;
      project.updatedAt = job.completedAt;
      await this.storage.projects.save(project);
      await this.storage.deployments.save(job);
      await this.storage.deployments.saveLogs({ deploymentId: job.id, entries: logs });

      this.recordAudit({
        eventType: "deployment_live",
        userId: job.userId,
        resourceId: job.id,
        timestamp: job.completedAt,
        details: { liveUrl: published.liveUrl },
      });
      return job;
    } catch (err) {
      const safeErr = redactHostingSecrets(
        err instanceof Error ? err.message : "Publish failed.",
        decryptedToken ? [decryptedToken] : []
      );
      job.status = signal.aborted ? "cancelled" : "failed";
      job.error = safeErr;
      job.completedAt = Date.now();
      job.updatedAt = job.completedAt;
      appendLog(job.currentStage, "error", safeErr);
      await this.storage.deployments.save(job);
      await this.storage.deployments.saveLogs({ deploymentId: job.id, entries: logs });
      this.recordAudit({
        eventType: signal.aborted ? "deployment_cancelled" : "deployment_failed",
        userId: job.userId,
        resourceId: job.id,
        timestamp: job.completedAt,
        details: { reason: safeErr },
      });
      return job;
    }
  }

  async cancelDeployment(userId: string, deploymentId: string): Promise<DeploymentJob> {
    this.assertEnabled();
    const job = await this.requireOwnedDeployment(userId, deploymentId);
    if (job.status === "live" || job.status === "failed" || job.status === "rolled_back") {
      return job;
    }
    const controller = this.activeControllers.get(job.id);
    if (controller) {
      controller.abort();
    }
    job.status = "cancelled";
    job.error = "Cancelled by user.";
    job.completedAt = Date.now();
    job.updatedAt = job.completedAt;
    await this.storage.deployments.save(job);
    this.recordAudit({
      eventType: "deployment_cancelled",
      userId: job.userId,
      resourceId: job.id,
      timestamp: job.completedAt,
      details: {},
    });
    return job;
  }

  async rollbackDeployment(
    userId: string,
    projectId: string,
    targetDeploymentId: string
  ): Promise<DeploymentJob> {
    this.assertEnabled();
    const project = await this.requireOwnedProject(userId, projectId);
    const target = await this.requireOwnedDeployment(userId, targetDeploymentId);

    if (target.projectId !== project.id) {
      throw new HostingSecurityError(
        "FORBIDDEN",
        "Target deployment belongs to a different project."
      );
    }
    if (target.status !== "live" && target.status !== "rolled_back") {
      throw new HostingSecurityError(
        "CONFLICT",
        "Can only roll back to a previously live deployment."
      );
    }

    const adapter = this.registry.getAdapter(project.providerId);
    let decryptedToken: string | undefined;
    if (project.providerId !== "byoai" && project.providerConnectionId) {
      const conn = await this.storage.providers.getById(project.providerConnectionId);
      if (conn) {
        decryptedToken = decryptProviderCredential(conn, userId, this.env);
      }
    }

    const rolled = adapter.rollback
      ? await adapter.rollback({ project, targetDeployment: target, decryptedToken })
      : { liveUrl: target.liveUrl || `https://${project.subdomain}.byoai.com` };

    const now = Date.now();
    const rollbackJob: DeploymentJob = {
      id: randomUUID(),
      userId: project.userId,
      projectId: project.id,
      workspaceId: project.workspaceId,
      providerId: project.providerId,
      idempotencyKey: `rollback:${target.id}:${now}`,
      status: "live",
      currentStage: "deployment_history_record",
      completedStages: ["deployment_execution", "live_url_generation", "deployment_history_record"],
      approvedByUser: true,
      approvedAt: now,
      liveUrl: rolled.liveUrl,
      rollbackFromDeploymentId: target.id,
      isMock: adapter.provider.isMock,
      createdAt: now,
      updatedAt: now,
      completedAt: now,
    };

    project.activeDeploymentId = rollbackJob.id;
    project.liveUrl = rolled.liveUrl;
    project.updatedAt = now;
    await this.storage.projects.save(project);
    await this.storage.deployments.save(rollbackJob);
    this.recordAudit({
      eventType: "deployment_rolled_back",
      userId: project.userId,
      resourceId: rollbackJob.id,
      timestamp: now,
      details: { targetDeploymentId: target.id, liveUrl: rolled.liveUrl },
    });
    return rollbackJob;
  }

  async getDeployment(userId: string, deploymentId: string): Promise<DeploymentJob> {
    this.assertEnabled();
    return this.requireOwnedDeployment(userId, deploymentId);
  }

  async getDeploymentLogs(userId: string, deploymentId: string): Promise<DeploymentLogs> {
    this.assertEnabled();
    await this.requireOwnedDeployment(userId, deploymentId);
    return (
      (await this.storage.deployments.getLogs(deploymentId)) ?? {
        deploymentId,
        entries: [],
      }
    );
  }

  async listDeployments(userId: string, projectId?: string): Promise<DeploymentJob[]> {
    this.assertEnabled();
    const uid = userId.trim();
    if (projectId) {
      await this.requireOwnedProject(uid, projectId);
      return this.storage.deployments.listByProject(uid, projectId);
    }
    return this.storage.deployments.listByUser(uid);
  }

  async getUsageAndQuota(userId: string): Promise<{
    usage: HostingUsage;
    quota: HostingQuota;
  }> {
    this.assertEnabled();
    return {
      usage: await this.usageTracker.getOrInitUsage(userId),
      quota: this.usageTracker.getQuota(),
    };
  }
}
