/**
 * Phase 5: External Hosting Provider Adapters (Vercel & Cloudflare — Mock/Local).
 *
 * Extensible provider architecture for user-owned hosting accounts.
 * Credentials are decrypted server-side only at dispatch time and never
 * exposed to the frontend or logs. Does NOT make real provider API calls
 * or bypass provider terms in Phase 5.
 */

import { randomUUID } from "node:crypto";
import { HostingSecurityError } from "../security/policy";
import type {
  BuildResult,
  DeploymentAdapter,
  DeploymentJob,
  HostingProject,
  HostingProvider,
} from "../types";

export const VERCEL_HOSTING_PROVIDER: HostingProvider = {
  id: "vercel",
  displayName: "Vercel (User Account)",
  isMock: true,
  supportsStatic: true,
  supportsBackendApi: true,
  supportsFullstack: true,
};

export const CLOUDFLARE_HOSTING_PROVIDER: HostingProvider = {
  id: "cloudflare",
  displayName: "Cloudflare Pages / Workers (User Account)",
  isMock: true,
  supportsStatic: true,
  supportsBackendApi: true,
  supportsFullstack: false,
};

export class VercelHostingAdapter implements DeploymentAdapter {
  readonly provider = VERCEL_HOSTING_PROVIDER;

  async deploy(input: {
    project: HostingProject;
    deployment: DeploymentJob;
    buildResult: BuildResult;
    decryptedToken?: string;
    signal: AbortSignal;
  }): Promise<{
    providerDeploymentId: string;
    liveUrl: string;
    healthOk: boolean;
  }> {
    if (input.signal.aborted) {
      throw new Error("Deployment cancelled.");
    }
    if (!input.decryptedToken || input.decryptedToken.trim().length < 8) {
      throw new HostingSecurityError(
        "CREDENTIAL_ERROR",
        "Valid Vercel user token is required for external deployment."
      );
    }
    if (!input.buildResult.success) {
      throw new Error("Cannot deploy a failed build to Vercel.");
    }

    const shortId = randomUUID().slice(0, 8);
    return {
      providerDeploymentId: `dpl_mock_${shortId}`,
      liveUrl: `https://${input.project.subdomain}-${shortId}.vercel.app`,
      healthOk: true,
    };
  }

  async rollback(input: {
    project: HostingProject;
    targetDeployment: DeploymentJob;
    decryptedToken?: string;
  }): Promise<{ liveUrl: string }> {
    if (!input.decryptedToken) {
      throw new HostingSecurityError(
        "CREDENTIAL_ERROR",
        "Vercel token required for rollback."
      );
    }
    return {
      liveUrl:
        input.targetDeployment.liveUrl ||
        `https://${input.project.subdomain}.vercel.app`,
    };
  }

  async verifyHealth(liveUrl: string): Promise<boolean> {
    return liveUrl.startsWith("https://");
  }
}

export class CloudflareHostingAdapter implements DeploymentAdapter {
  readonly provider = CLOUDFLARE_HOSTING_PROVIDER;

  async deploy(input: {
    project: HostingProject;
    deployment: DeploymentJob;
    buildResult: BuildResult;
    decryptedToken?: string;
    signal: AbortSignal;
  }): Promise<{
    providerDeploymentId: string;
    liveUrl: string;
    healthOk: boolean;
  }> {
    if (input.signal.aborted) {
      throw new Error("Deployment cancelled.");
    }
    if (!input.decryptedToken || input.decryptedToken.trim().length < 8) {
      throw new HostingSecurityError(
        "CREDENTIAL_ERROR",
        "Valid Cloudflare user token is required for external deployment."
      );
    }
    if (input.project.projectType === "fullstack") {
      throw new HostingSecurityError(
        "UNSUPPORTED_TARGET",
        "Cloudflare adapter does not support fullstack Node runtime targets in this configuration."
      );
    }

    const shortId = randomUUID().slice(0, 8);
    return {
      providerDeploymentId: `cf_mock_${shortId}`,
      liveUrl: `https://${input.project.subdomain}-${shortId}.pages.dev`,
      healthOk: true,
    };
  }

  async rollback(input: {
    project: HostingProject;
    targetDeployment: DeploymentJob;
    decryptedToken?: string;
  }): Promise<{ liveUrl: string }> {
    if (!input.decryptedToken) {
      throw new HostingSecurityError(
        "CREDENTIAL_ERROR",
        "Cloudflare token required for rollback."
      );
    }
    return {
      liveUrl:
        input.targetDeployment.liveUrl ||
        `https://${input.project.subdomain}.pages.dev`,
    };
  }

  async verifyHealth(liveUrl: string): Promise<boolean> {
    return liveUrl.startsWith("https://");
  }
}
