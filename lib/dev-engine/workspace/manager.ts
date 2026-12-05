/**
 * Centralized Secure Workspace Manager (Phase 4).
 *
 * Enforces:
 * - `DEV_ENGINE_ENABLED=true` feature flag gate.
 * - Strict authenticated `userId` ownership on every operation.
 * - Path traversal, symlink escape, and hidden secret file denial.
 * - Per-file & per-workspace storage limits.
 * - Audit trail for all lifecycle & file mutations.
 */

import { randomUUID } from "node:crypto";
import { assertDevEngineEnabled } from "../feature-flag";
import {
  validateWorkspaceRelativePath,
  WorkspaceSecurityError,
} from "./path-guard";
import {
  createWorkspaceSnapshot,
  restoreWorkspaceSnapshot,
} from "./snapshot";
import {
  buildGcsWorkspacePrefix,
  createInMemoryWorkspaceStorage,
} from "./storage";
import type {
  ProjectCategory,
  WorkspaceAuditEvent,
  WorkspaceFileEntry,
  WorkspaceMetadata,
  WorkspaceSnapshotMetadata,
  WorkspaceStorage,
} from "./types";

export const DEFAULT_MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
export const DEFAULT_MAX_WORKSPACE_BYTES = 25 * 1024 * 1024; // 25 MB
export const DEFAULT_MAX_WORKSPACES_PER_USER = 20;

export class WorkspaceManager {
  readonly storage: WorkspaceStorage;
  private readonly env: Record<string, string | undefined>;
  private readonly maxFileBytes: number;
  private readonly maxWorkspaceBytes: number;
  private readonly maxWorkspacesPerUser: number;
  private readonly auditEvents: WorkspaceAuditEvent[] = [];
  private readonly workspaceLocks = new Map<string, Promise<unknown>>();

  constructor(opts: {
    storage?: WorkspaceStorage;
    env?: Record<string, string | undefined>;
    maxFileBytes?: number;
    maxWorkspaceBytes?: number;
    maxWorkspacesPerUser?: number;
  } = {}) {
    this.storage = opts.storage || createInMemoryWorkspaceStorage();
    this.env = opts.env || process.env;
    this.maxFileBytes = opts.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
    this.maxWorkspaceBytes = opts.maxWorkspaceBytes ?? DEFAULT_MAX_WORKSPACE_BYTES;
    this.maxWorkspacesPerUser =
      opts.maxWorkspacesPerUser ?? DEFAULT_MAX_WORKSPACES_PER_USER;
  }

  private assertEnabled(): void {
    assertDevEngineEnabled(this.env);
  }

  private async requireOwnedWorkspace(
    userId: string,
    workspaceId: string
  ): Promise<WorkspaceMetadata> {
    const ws = await this.storage.metadata.getById(workspaceId);
    if (!ws || ws.status === "deleted") {
      throw new Error("Workspace not found.");
    }
    if (ws.userId !== userId.trim()) {
      throw new WorkspaceSecurityError(
        "FORBIDDEN",
        "Forbidden: cross-user workspace access denied."
      );
    }
    return ws;
  }

  private recordAudit(event: WorkspaceAuditEvent): void {
    this.auditEvents.push(event);
  }

  private withWorkspaceLock<T>(workspaceId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.workspaceLocks.get(workspaceId) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const settled = run.catch(() => undefined);
    this.workspaceLocks.set(workspaceId, settled);
    settled.finally(() => {
      if (this.workspaceLocks.get(workspaceId) === settled) {
        this.workspaceLocks.delete(workspaceId);
      }
    });
    return run;
  }

  async createWorkspace(input: {
    userId: string;
    name: string;
    category: ProjectCategory;
    gcsBucket?: string;
    now?: number;
  }): Promise<WorkspaceMetadata> {
    this.assertEnabled();
    const userId = input.userId.trim();
    if (!userId) throw new Error("Authenticated userId is required.");

    const existing = await this.storage.metadata.listByUser(userId);
    if (existing.length >= this.maxWorkspacesPerUser) {
      throw new WorkspaceSecurityError(
        "LIMIT_EXCEEDED",
        `Workspace limit (${this.maxWorkspacesPerUser}) reached for user.`
      );
    }

    const id = randomUUID();
    const now = input.now ?? Date.now();
    const meta: WorkspaceMetadata = {
      id,
      userId,
      name: input.name.trim().slice(0, 64) || "Untitled Project",
      category: input.category,
      gcsPrefix: buildGcsWorkspacePrefix(
        input.gcsBucket || "byo-ai-workspaces",
        userId,
        id
      ),
      storageBytes: 0,
      status: "active",
      createdAt: now,
      updatedAt: now,
      lastActiveAt: now,
    };

    await this.storage.metadata.save(meta);
    this.recordAudit({
      eventType: "workspace_created",
      userId,
      workspaceId: id,
      timestamp: now,
      details: { category: input.category, name: meta.name },
    });
    return { ...meta };
  }

  async listWorkspaces(userId: string): Promise<WorkspaceMetadata[]> {
    this.assertEnabled();
    return this.storage.metadata.listByUser(userId.trim());
  }

  async inspectWorkspace(
    userId: string,
    workspaceId: string
  ): Promise<WorkspaceMetadata> {
    this.assertEnabled();
    return this.requireOwnedWorkspace(userId, workspaceId);
  }

  async archiveWorkspace(
    userId: string,
    workspaceId: string
  ): Promise<WorkspaceMetadata> {
    this.assertEnabled();
    const ws = await this.requireOwnedWorkspace(userId, workspaceId);
    ws.status = "archived";
    ws.updatedAt = Date.now();
    await this.storage.metadata.save(ws);
    this.recordAudit({
      eventType: "workspace_archived",
      userId: ws.userId,
      workspaceId: ws.id,
      timestamp: ws.updatedAt,
      details: {},
    });
    return { ...ws };
  }

  async deleteWorkspace(userId: string, workspaceId: string): Promise<void> {
    this.assertEnabled();
    return this.withWorkspaceLock(workspaceId, async () => {
      const ws = await this.requireOwnedWorkspace(userId, workspaceId);
      await this.storage.fs.deleteWorkspaceFiles(ws.id);
      ws.status = "deleted";
      ws.storageBytes = 0;
      ws.updatedAt = Date.now();
      await this.storage.metadata.save(ws);
      this.recordAudit({
        eventType: "workspace_deleted",
        userId: ws.userId,
        workspaceId: ws.id,
        timestamp: ws.updatedAt,
        details: {},
      });
    });
  }

  async writeFile(
    userId: string,
    workspaceId: string,
    relativePath: string,
    content: Buffer | string
  ): Promise<WorkspaceFileEntry> {
    this.assertEnabled();
    return this.withWorkspaceLock(workspaceId, async () => {
      const ws = await this.requireOwnedWorkspace(userId, workspaceId);
      if (ws.status !== "active") {
        throw new Error("Cannot write files to an archived workspace.");
      }

      const safePath = validateWorkspaceRelativePath(relativePath);
      const buf =
        typeof content === "string" ? Buffer.from(content, "utf8") : content;

      if (buf.byteLength > this.maxFileBytes) {
        throw new WorkspaceSecurityError(
          "LIMIT_EXCEEDED",
          `File "${safePath}" exceeds maximum size of ${this.maxFileBytes} bytes.`
        );
      }

      const currentBytes = await this.storage.fs.getTotalBytes(ws.id);
      let existingSize = 0;
      try {
        const old = await this.storage.fs.readFile(ws.id, safePath);
        existingSize = old.byteLength;
      } catch {
        existingSize = 0;
      }

      const projectedBytes = currentBytes - existingSize + buf.byteLength;
      if (projectedBytes > this.maxWorkspaceBytes) {
        throw new WorkspaceSecurityError(
          "LIMIT_EXCEEDED",
          `Workspace storage limit of ${this.maxWorkspaceBytes} bytes exceeded.`
        );
      }

      const entry = await this.storage.fs.writeFile(ws.id, safePath, buf);
      ws.storageBytes = projectedBytes;
      ws.lastActiveAt = entry.updatedAt;
      ws.updatedAt = entry.updatedAt;
      await this.storage.metadata.save(ws);

      this.recordAudit({
        eventType: "file_written",
        userId: ws.userId,
        workspaceId: ws.id,
        timestamp: entry.updatedAt,
        details: { path: safePath, sizeBytes: entry.sizeBytes },
      });

      return entry;
    });
  }

  async readFile(
    userId: string,
    workspaceId: string,
    relativePath: string
  ): Promise<Buffer> {
    this.assertEnabled();
    const ws = await this.requireOwnedWorkspace(userId, workspaceId);
    const safePath = validateWorkspaceRelativePath(relativePath);
    return this.storage.fs.readFile(ws.id, safePath);
  }

  async deleteFile(
    userId: string,
    workspaceId: string,
    relativePath: string
  ): Promise<void> {
    this.assertEnabled();
    return this.withWorkspaceLock(workspaceId, async () => {
      const ws = await this.requireOwnedWorkspace(userId, workspaceId);
      const safePath = validateWorkspaceRelativePath(relativePath);
      await this.storage.fs.deleteFile(ws.id, safePath);
      ws.storageBytes = await this.storage.fs.getTotalBytes(ws.id);
      ws.updatedAt = Date.now();
      await this.storage.metadata.save(ws);
      this.recordAudit({
        eventType: "file_deleted",
        userId: ws.userId,
        workspaceId: ws.id,
        timestamp: ws.updatedAt,
        details: { path: safePath },
      });
    });
  }

  async listFiles(
    userId: string,
    workspaceId: string
  ): Promise<WorkspaceFileEntry[]> {
    this.assertEnabled();
    const ws = await this.requireOwnedWorkspace(userId, workspaceId);
    return this.storage.fs.listFiles(ws.id);
  }

  async createSnapshot(
    userId: string,
    workspaceId: string,
    idempotencyKey: string
  ): Promise<WorkspaceSnapshotMetadata> {
    this.assertEnabled();
    const ws = await this.requireOwnedWorkspace(userId, workspaceId);
    const snap = await createWorkspaceSnapshot({
      storage: this.storage,
      userId: ws.userId,
      workspaceId: ws.id,
      idempotencyKey,
      maxSnapshotBytes: this.maxWorkspaceBytes,
    });
    this.recordAudit({
      eventType: "snapshot_created",
      userId: ws.userId,
      workspaceId: ws.id,
      timestamp: Date.now(),
      details: { snapshotId: snap.id, fileCount: snap.fileCount },
    });
    return snap;
  }

  async restoreSnapshot(
    userId: string,
    workspaceId: string,
    snapshotId: string
  ): Promise<{ restoredFiles: number; totalBytes: number }> {
    this.assertEnabled();
    return this.withWorkspaceLock(workspaceId, async () => {
      const ws = await this.requireOwnedWorkspace(userId, workspaceId);
      const res = await restoreWorkspaceSnapshot({
        storage: this.storage,
        userId: ws.userId,
        targetWorkspaceId: ws.id,
        snapshotId,
      });
      ws.storageBytes = res.totalBytes;
      ws.updatedAt = Date.now();
      await this.storage.metadata.save(ws);
      this.recordAudit({
        eventType: "snapshot_restored",
        userId: ws.userId,
        workspaceId: ws.id,
        timestamp: ws.updatedAt,
        details: { snapshotId, restoredFiles: res.restoredFiles },
      });
      return res;
    });
  }

  getAuditEvents(userId: string): WorkspaceAuditEvent[] {
    this.assertEnabled();
    const uid = userId.trim();
    return this.auditEvents.filter((e) => e.userId === uid);
  }
}
