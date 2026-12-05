/**
 * Phase 5: Hosting Fair-Use Quotas & Usage Tracking.
 *
 * Free tier is subject to strict configurable fair-use limits to prevent abuse
 * and control infrastructure costs. Paid plans are NOT activated in Phase 5.
 */

import { HostingSecurityError } from "../security/policy";
import type { HostingUsageStore } from "../storage/store";
import type { HostingPlanTier, HostingQuota, HostingUsage } from "../types";

export const DEFAULT_FREE_HOSTING_QUOTA: HostingQuota = {
  planTier: "free",
  maxWebsites: 3,
  maxStorageBytes: 100 * 1024 * 1024, // 100 MB
  maxMonthlyBandwidthBytes: 5 * 1024 * 1024 * 1024, // 5 GB
  maxBuildMinutesPerMonth: 30,
  maxDeploymentsPerDay: 15,
  maxMemoryMb: 256,
  maxCpuCores: 0.5,
  maxBackendExecutionMs: 10_000,
};

export const FUTURE_PRO_HOSTING_QUOTA_TEMPLATE: HostingQuota = {
  planTier: "pro_future",
  maxWebsites: 25,
  maxStorageBytes: 5 * 1024 * 1024 * 1024, // 5 GB
  maxMonthlyBandwidthBytes: 100 * 1024 * 1024 * 1024, // 100 GB
  maxBuildMinutesPerMonth: 500,
  maxDeploymentsPerDay: 150,
  maxMemoryMb: 1024,
  maxCpuCores: 2,
  maxBackendExecutionMs: 30_000,
};

export function resolveHostingQuota(
  planTier: HostingPlanTier = "free",
  overrides?: Partial<HostingQuota>
): HostingQuota {
  // Paid plans are not active in Phase 5; pro_future falls back to template only for modeling.
  const base =
    planTier === "pro_future"
      ? FUTURE_PRO_HOSTING_QUOTA_TEMPLATE
      : DEFAULT_FREE_HOSTING_QUOTA;
  return { ...base, ...overrides };
}

export function currentMonthKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 7);
}

export function currentDayKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export class HostingUsageTracker {
  private readonly store: HostingUsageStore;
  private readonly quota: HostingQuota;

  constructor(store: HostingUsageStore, quota: HostingQuota = DEFAULT_FREE_HOSTING_QUOTA) {
    this.store = store;
    this.quota = quota;
  }

  getQuota(): HostingQuota {
    return { ...this.quota };
  }

  async getOrInitUsage(userId: string, now = Date.now()): Promise<HostingUsage> {
    const uid = userId.trim();
    const periodKey = currentMonthKey(now);
    const dayKey = currentDayKey(now);
    const existing = await this.store.get(uid, periodKey);
    if (existing) {
      if (existing.deploymentsDayKey !== dayKey) {
        existing.deploymentsToday = 0;
        existing.deploymentsDayKey = dayKey;
        existing.updatedAt = now;
        await this.store.save(existing);
      }
      return existing;
    }

    const fresh: HostingUsage = {
      userId: uid,
      periodKey,
      websitesCount: 0,
      storageBytesUsed: 0,
      monthlyBandwidthBytesUsed: 0,
      buildMinutesUsed: 0,
      deploymentsToday: 0,
      deploymentsDayKey: dayKey,
      backendExecutionMsUsed: 0,
      updatedAt: now,
    };
    await this.store.save(fresh);
    return fresh;
  }

  async assertCanCreateWebsite(userId: string, now = Date.now()): Promise<void> {
    const usage = await this.getOrInitUsage(userId, now);
    if (usage.websitesCount >= this.quota.maxWebsites) {
      throw new HostingSecurityError(
        "QUOTA_EXCEEDED",
        `Free hosting limit reached: maximum ${this.quota.maxWebsites} websites allowed.`
      );
    }
  }

  async recordWebsiteCountDelta(
    userId: string,
    delta: number,
    now = Date.now()
  ): Promise<HostingUsage> {
    const usage = await this.getOrInitUsage(userId, now);
    usage.websitesCount = Math.max(0, usage.websitesCount + delta);
    usage.updatedAt = now;
    await this.store.save(usage);
    return usage;
  }

  async assertCanDeploy(userId: string, now = Date.now()): Promise<HostingUsage> {
    const usage = await this.getOrInitUsage(userId, now);
    if (usage.deploymentsToday >= this.quota.maxDeploymentsPerDay) {
      throw new HostingSecurityError(
        "QUOTA_EXCEEDED",
        `Daily deployment limit (${this.quota.maxDeploymentsPerDay}/day) reached.`
      );
    }
    if (usage.buildMinutesUsed >= this.quota.maxBuildMinutesPerMonth) {
      throw new HostingSecurityError(
        "QUOTA_EXCEEDED",
        `Monthly build minutes limit (${this.quota.maxBuildMinutesPerMonth} min) reached.`
      );
    }
    if (usage.monthlyBandwidthBytesUsed >= this.quota.maxMonthlyBandwidthBytes) {
      throw new HostingSecurityError(
        "QUOTA_EXCEEDED",
        "Monthly bandwidth quota exceeded."
      );
    }
    return usage;
  }

  async recordDeploymentUsage(
    userId: string,
    opts: {
      artifactBytes: number;
      buildDurationMs: number;
      bandwidthBytes?: number;
      now?: number;
    }
  ): Promise<HostingUsage> {
    const now = opts.now ?? Date.now();
    const usage = await this.getOrInitUsage(userId, now);

    const projectedStorage = usage.storageBytesUsed + Math.max(0, opts.artifactBytes);
    if (projectedStorage > this.quota.maxStorageBytes) {
      throw new HostingSecurityError(
        "QUOTA_EXCEEDED",
        `Storage quota (${this.quota.maxStorageBytes} bytes) exceeded.`
      );
    }

    usage.deploymentsToday += 1;
    usage.storageBytesUsed = projectedStorage;
    usage.buildMinutesUsed += Math.max(0, opts.buildDurationMs) / 60_000;
    usage.monthlyBandwidthBytesUsed += Math.max(0, opts.bandwidthBytes ?? 0);
    usage.updatedAt = now;
    await this.store.save(usage);
    return usage;
  }
}
