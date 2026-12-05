/**
 * Phase 5: BYO AI Universal Hosting & Deployment Engine — Core Types
 *
 * Separates Hosting Engine abstractions from Phase 4 Development Engine
 * while allowing controlled integration with WorkspaceManager & WorkerDispatcher.
 */

export type HostingProviderId = "byoai" | "vercel" | "cloudflare";

export type HostingProjectType =
  | "html_css_js"
  | "react"
  | "nextjs"
  | "static"
  | "backend_api"
  | "fullstack";

export type UnsupportedWebTargetType = "android_app" | "game_2d" | "game_3d";

export type HostingPlanTier = "free" | "pro_future";

export type DeploymentStatus =
  | "pending_validation"
  | "building"
  | "awaiting_approval"
  | "deploying"
  | "verifying_health"
  | "live"
  | "failed"
  | "cancelled"
  | "rolled_back";

export type PipelineStage =
  | "project_validation"
  | "framework_detection"
  | "dependency_validation"
  | "secure_build_preparation"
  | "build_execution"
  | "build_result_verification"
  | "artifact_generation"
  | "deployment_approval"
  | "deployment_execution"
  | "health_verification"
  | "live_url_generation"
  | "deployment_history_record";

export type HostingProject = {
  id: string;
  userId: string;
  workspaceId: string;
  name: string;
  subdomain: string; // e.g. "myshop" -> myshop.byoai.com
  projectType: HostingProjectType;
  providerId: HostingProviderId;
  providerConnectionId?: string;
  planTier: HostingPlanTier;
  activeDeploymentId?: string;
  liveUrl?: string;
  customDomains: string[];
  status: "active" | "suspended" | "deleted";
  createdAt: number;
  updatedAt: number;
};

export type BuildResult = {
  success: boolean;
  frameworkDetected: HostingProjectType;
  artifactCount: number;
  artifactBytes: number;
  artifactChecksumSha256: string;
  durationMs: number;
  exitCode: number;
  error?: string;
  isMockExecution: boolean;
};

export type DeploymentLogEntry = {
  timestamp: number;
  stage: PipelineStage;
  level: "info" | "warn" | "error";
  message: string;
};

export type DeploymentLogs = {
  deploymentId: string;
  entries: DeploymentLogEntry[];
};

export type DeploymentJob = {
  id: string;
  userId: string;
  projectId: string;
  workspaceId: string;
  providerId: HostingProviderId;
  idempotencyKey: string;
  status: DeploymentStatus;
  currentStage: PipelineStage;
  completedStages: PipelineStage[];
  approvedByUser: boolean;
  approvedAt?: number;
  buildResult?: BuildResult;
  liveUrl?: string;
  providerDeploymentId?: string;
  rollbackFromDeploymentId?: string;
  error?: string;
  isMock: boolean;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
};

export type SSLStatus =
  | "unprovisioned"
  | "pending_dns"
  | "issuing"
  | "active"
  | "expired"
  | "failed";

export type DomainVerification = {
  method: "dns_txt";
  recordName: string;
  recordValue: string;
  verified: boolean;
  verifiedAt?: number;
};

export type DomainRecord = {
  id: string;
  userId: string;
  projectId: string;
  domain: string;
  ownershipType: "byoai_managed_future" | "external_byod";
  verification: DomainVerification;
  dnsConfigured: boolean;
  sslStatus: SSLStatus;
  registrarCostUsd?: number;
  applicableFeesUsd?: number;
  customerPriceUsd?: number;
  netMarginUsd?: number;
  renewsAt?: number;
  isMock: boolean;
  createdAt: number;
  updatedAt: number;
};

export type HostingQuota = {
  planTier: HostingPlanTier;
  maxWebsites: number;
  maxStorageBytes: number;
  maxMonthlyBandwidthBytes: number;
  maxBuildMinutesPerMonth: number;
  maxDeploymentsPerDay: number;
  maxMemoryMb: number;
  maxCpuCores: number;
  maxBackendExecutionMs: number;
};

export type HostingUsage = {
  userId: string;
  periodKey: string; // e.g. "2026-12"
  websitesCount: number;
  storageBytesUsed: number;
  monthlyBandwidthBytesUsed: number;
  buildMinutesUsed: number;
  deploymentsToday: number;
  deploymentsDayKey: string;
  backendExecutionMsUsed: number;
  updatedAt: number;
};

export type HostingSecurityPolicy = {
  requireApprovalBeforePublish: boolean;
  allowExternalProviderUrlsOnlyHttps: boolean;
  blockPrivateNetworkTargets: boolean;
  maxBuildTimeoutMs: number;
  maxLogEntriesPerDeployment: number;
  maxArtifactBytes: number;
};

export type EncryptedProviderConnection = {
  id: string;
  userId: string;
  providerId: Exclude<HostingProviderId, "byoai">;
  label: string;
  encryptedToken: string;
  iv: string;
  authTag: string;
  keyVersion: number;
  tokenHint: string;
  status: "connected" | "revoked" | "disconnected";
  isMock: boolean;
  createdAt: number;
  updatedAt: number;
};

export type PublicProviderConnection = Omit<
  EncryptedProviderConnection,
  "encryptedToken" | "iv" | "authTag"
>;

export type HostingAuditEvent = {
  eventType:
    | "project_created"
    | "project_deleted"
    | "deployment_started"
    | "deployment_approved"
    | "deployment_live"
    | "deployment_failed"
    | "deployment_cancelled"
    | "deployment_rolled_back"
    | "provider_connected"
    | "provider_disconnected"
    | "provider_revoked"
    | "domain_added"
    | "domain_verified";
  userId: string;
  resourceId: string;
  timestamp: number;
  details: Record<string, unknown>;
};

export interface HostingProvider {
  readonly id: HostingProviderId;
  readonly displayName: string;
  readonly isMock: boolean;
  readonly supportsStatic: boolean;
  readonly supportsBackendApi: boolean;
  readonly supportsFullstack: boolean;
}

export interface DeploymentAdapter {
  readonly provider: HostingProvider;
  deploy(input: {
    project: HostingProject;
    deployment: DeploymentJob;
    buildResult: BuildResult;
    decryptedToken?: string;
    signal: AbortSignal;
  }): Promise<{
    providerDeploymentId: string;
    liveUrl: string;
    healthOk: boolean;
  }>;
  rollback?(input: {
    project: HostingProject;
    targetDeployment: DeploymentJob;
    decryptedToken?: string;
  }): Promise<{ liveUrl: string }>;
  verifyHealth?(liveUrl: string): Promise<boolean>;
}
