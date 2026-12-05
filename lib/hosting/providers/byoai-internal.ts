/**
 * Phase 5: BYO AI Internal Hosting Adapter (Mock/Local Foundation).
 *
 * Models `*.byoai.com` subdomain hosting for static, frontend, backend/API,
 * and full-stack web applications. Does NOT provision real DNS/CDN/Cloud Run
 * resources in Phase 5.
 */

import { randomUUID } from "node:crypto";
import type {
  BuildResult,
  DeploymentAdapter,
  DeploymentJob,
  HostingProject,
  HostingProvider,
} from "../types";

export const BYOAI_INTERNAL_PROVIDER: HostingProvider = {
  id: "byoai",
  displayName: "BYO AI Hosting (Free Tier)",
  isMock: true,
  supportsStatic: true,
  supportsBackendApi: true,
  supportsFullstack: true,
};

export class ByoAiInternalHostingAdapter implements DeploymentAdapter {
  readonly provider = BYOAI_INTERNAL_PROVIDER;
  private readonly baseDomain: string;

  constructor(baseDomain = "byoai.com") {
    this.baseDomain = baseDomain;
  }

  async deploy(input: {
    project: HostingProject;
    deployment: DeploymentJob;
    buildResult: BuildResult;
    signal: AbortSignal;
  }): Promise<{
    providerDeploymentId: string;
    liveUrl: string;
    healthOk: boolean;
  }> {
    if (input.signal.aborted) {
      throw new Error("Deployment cancelled before publishing.");
    }
    if (!input.buildResult.success) {
      throw new Error("Cannot deploy a failed build.");
    }

    const providerDeploymentId = `byoai_dep_${randomUUID().slice(0, 12)}`;
    const liveUrl = `https://${input.project.subdomain}.${this.baseDomain}`;

    return {
      providerDeploymentId,
      liveUrl,
      healthOk: true,
    };
  }

  async rollback(input: {
    project: HostingProject;
    targetDeployment: DeploymentJob;
  }): Promise<{ liveUrl: string }> {
    return {
      liveUrl:
        input.targetDeployment.liveUrl ||
        `https://${input.project.subdomain}.${this.baseDomain}`,
    };
  }

  async verifyHealth(liveUrl: string): Promise<boolean> {
    return liveUrl.startsWith("https://");
  }
}
