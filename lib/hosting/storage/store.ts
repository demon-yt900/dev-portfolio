/**
 * Phase 5: Hosting Storage Interfaces & In-Memory Mock Adapter.
 *
 * Production Note: In-memory stores are for local development and testing only.
 * Production deployments will back these interfaces with Neon Postgres + GCS.
 */

import type {
  DeploymentJob,
  DeploymentLogs,
  DomainRecord,
  EncryptedProviderConnection,
  HostingAuditEvent,
  HostingProject,
  HostingUsage,
} from "../types";

export interface HostingProjectStore {
  save(project: HostingProject): Promise<void>;
  getById(projectId: string): Promise<HostingProject | null>;
  findBySubdomain(subdomain: string): Promise<HostingProject | null>;
  listByUser(userId: string): Promise<HostingProject[]>;
}

export interface DeploymentJobStore {
  save(job: DeploymentJob): Promise<void>;
  getById(deploymentId: string): Promise<DeploymentJob | null>;
  findByIdempotency(
    userId: string,
    projectId: string,
    idempotencyKey: string
  ): Promise<DeploymentJob | null>;
  listByProject(userId: string, projectId: string): Promise<DeploymentJob[]>;
  listByUser(userId: string): Promise<DeploymentJob[]>;
  saveLogs(logs: DeploymentLogs): Promise<void>;
  getLogs(deploymentId: string): Promise<DeploymentLogs | null>;
}

export interface DomainStore {
  save(domain: DomainRecord): Promise<void>;
  getById(domainId: string): Promise<DomainRecord | null>;
  findByDomainName(domainName: string): Promise<DomainRecord | null>;
  listByUser(userId: string, projectId?: string): Promise<DomainRecord[]>;
}

export interface ProviderConnectionStore {
  save(conn: EncryptedProviderConnection): Promise<void>;
  getById(connectionId: string): Promise<EncryptedProviderConnection | null>;
  listByUser(userId: string): Promise<EncryptedProviderConnection[]>;
}

export interface HostingUsageStore {
  get(userId: string, periodKey: string): Promise<HostingUsage | null>;
  save(usage: HostingUsage): Promise<void>;
}

export type HostingStorage = {
  readonly isMock: boolean;
  projects: HostingProjectStore;
  deployments: DeploymentJobStore;
  domains: DomainStore;
  providers: ProviderConnectionStore;
  usage: HostingUsageStore;
  auditEvents: HostingAuditEvent[];
};

export class InMemoryHostingStorage implements HostingStorage {
  readonly isMock = true;
  private readonly projectMap = new Map<string, HostingProject>();
  private readonly deploymentMap = new Map<string, DeploymentJob>();
  private readonly logMap = new Map<string, DeploymentLogs>();
  private readonly domainMap = new Map<string, DomainRecord>();
  private readonly providerMap = new Map<string, EncryptedProviderConnection>();
  private readonly usageMap = new Map<string, HostingUsage>();
  readonly auditEvents: HostingAuditEvent[] = [];

  readonly projects: HostingProjectStore = {
    save: async (project) => {
      this.projectMap.set(project.id, structuredClone(project));
    },
    getById: async (projectId) => {
      const found = this.projectMap.get(projectId);
      return found ? structuredClone(found) : null;
    },
    findBySubdomain: async (subdomain) => {
      const clean = subdomain.trim().toLowerCase();
      for (const p of this.projectMap.values()) {
        if (p.status !== "deleted" && p.subdomain === clean) {
          return structuredClone(p);
        }
      }
      return null;
    },
    listByUser: async (userId) => {
      const uid = userId.trim();
      return [...this.projectMap.values()]
        .filter((p) => p.userId === uid && p.status !== "deleted")
        .map((p) => structuredClone(p));
    },
  };

  readonly deployments: DeploymentJobStore = {
    save: async (job) => {
      this.deploymentMap.set(job.id, structuredClone(job));
    },
    getById: async (deploymentId) => {
      const found = this.deploymentMap.get(deploymentId);
      return found ? structuredClone(found) : null;
    },
    findByIdempotency: async (userId, projectId, idempotencyKey) => {
      for (const d of this.deploymentMap.values()) {
        if (
          d.userId === userId &&
          d.projectId === projectId &&
          d.idempotencyKey === idempotencyKey
        ) {
          return structuredClone(d);
        }
      }
      return null;
    },
    listByProject: async (userId, projectId) => {
      return [...this.deploymentMap.values()]
        .filter((d) => d.userId === userId && d.projectId === projectId)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((d) => structuredClone(d));
    },
    listByUser: async (userId) => {
      return [...this.deploymentMap.values()]
        .filter((d) => d.userId === userId)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((d) => structuredClone(d));
    },
    saveLogs: async (logs) => {
      this.logMap.set(logs.deploymentId, structuredClone(logs));
    },
    getLogs: async (deploymentId) => {
      const found = this.logMap.get(deploymentId);
      return found ? structuredClone(found) : null;
    },
  };

  readonly domains: DomainStore = {
    save: async (domain) => {
      this.domainMap.set(domain.id, structuredClone(domain));
    },
    getById: async (domainId) => {
      const found = this.domainMap.get(domainId);
      return found ? structuredClone(found) : null;
    },
    findByDomainName: async (domainName) => {
      const clean = domainName.trim().toLowerCase();
      for (const d of this.domainMap.values()) {
        if (d.domain === clean) return structuredClone(d);
      }
      return null;
    },
    listByUser: async (userId, projectId) => {
      return [...this.domainMap.values()]
        .filter(
          (d) =>
            d.userId === userId &&
            (projectId === undefined || d.projectId === projectId)
        )
        .map((d) => structuredClone(d));
    },
  };

  readonly providers: ProviderConnectionStore = {
    save: async (conn) => {
      this.providerMap.set(conn.id, structuredClone(conn));
    },
    getById: async (connectionId) => {
      const found = this.providerMap.get(connectionId);
      return found ? structuredClone(found) : null;
    },
    listByUser: async (userId) => {
      return [...this.providerMap.values()]
        .filter((c) => c.userId === userId)
        .map((c) => structuredClone(c));
    },
  };

  readonly usage: HostingUsageStore = {
    get: async (userId, periodKey) => {
      const found = this.usageMap.get(`${userId}:${periodKey}`);
      return found ? structuredClone(found) : null;
    },
    save: async (usage) => {
      this.usageMap.set(
        `${usage.userId}:${usage.periodKey}`,
        structuredClone(usage)
      );
    },
  };
}

export function createInMemoryHostingStorage(): HostingStorage {
  return new InMemoryHostingStorage();
}
