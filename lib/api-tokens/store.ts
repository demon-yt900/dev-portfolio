/**
 * In-Memory API Token Store (Local/Mock Adapter).
 *
 * Production deployments will back `ApiTokenStore` with Neon PostgreSQL
 * using `db/migrations/002_api_tokens_init.sql`.
 */

import type {
  ApiTokenAuditEvent,
  ApiTokenRecord,
  ApiTokenStore,
  ApiTokenUsageLog,
} from "./types";

export class InMemoryApiTokenStore implements ApiTokenStore {
  private readonly tokens = new Map<string, ApiTokenRecord>();
  private readonly usageLogs: ApiTokenUsageLog[] = [];
  private readonly auditEvents: ApiTokenAuditEvent[] = [];

  async save(record: ApiTokenRecord): Promise<void> {
    this.tokens.set(record.id, structuredClone(record));
  }

  async getById(tokenId: string): Promise<ApiTokenRecord | null> {
    const found = this.tokens.get(tokenId);
    return found ? structuredClone(found) : null;
  }

  async findByHash(tokenHash: string): Promise<ApiTokenRecord | null> {
    for (const rec of this.tokens.values()) {
      if (rec.tokenHash === tokenHash) {
        return structuredClone(rec);
      }
    }
    return null;
  }

  async listByUser(userId: string): Promise<ApiTokenRecord[]> {
    const uid = userId.trim();
    return [...this.tokens.values()]
      .filter((t) => t.userId === uid)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((t) => structuredClone(t));
  }

  async appendUsageLog(log: ApiTokenUsageLog): Promise<void> {
    this.usageLogs.unshift(structuredClone(log));
    if (this.usageLogs.length > 500) {
      this.usageLogs.length = 500;
    }
  }

  async listUsageLogsByUser(
    userId: string,
    limit = 25
  ): Promise<ApiTokenUsageLog[]> {
    const uid = userId.trim();
    return this.usageLogs
      .filter((l) => l.userId === uid)
      .slice(0, limit)
      .map((l) => structuredClone(l));
  }

  async appendAuditEvent(event: ApiTokenAuditEvent): Promise<void> {
    this.auditEvents.unshift(structuredClone(event));
    if (this.auditEvents.length > 500) {
      this.auditEvents.length = 500;
    }
  }

  async listAuditEventsByUser(
    userId: string,
    limit = 25
  ): Promise<ApiTokenAuditEvent[]> {
    const uid = userId.trim();
    return this.auditEvents
      .filter((e) => e.userId === uid)
      .slice(0, limit)
      .map((e) => structuredClone(e));
  }
}
