/**
 * In-Memory / Local Workspace Storage Adapter + GCS Prefix Helper.
 *
 * Production Note: Cloud Run container filesystems are ephemeral (RAM-backed).
 * Production deployments will back these interfaces with Neon (`WorkspaceMetadataStore`)
 * and Google Cloud Storage (`WorkspaceFileSystem` / `WorkspaceSnapshotStore`).
 */

import { createHash } from "node:crypto";
import { WorkspaceSecurityError } from "./path-guard";
import type {
  WorkspaceFileEntry,
  WorkspaceFileSystem,
  WorkspaceMetadata,
  WorkspaceMetadataStore,
  WorkspaceSnapshotMetadata,
  WorkspaceSnapshotPayload,
  WorkspaceSnapshotStore,
  WorkspaceStorage,
} from "./types";

export function buildGcsWorkspacePrefix(
  bucket: string,
  userId: string,
  workspaceId: string
): string {
  const cleanBucket = bucket.replace(/[^a-z0-9._-]/gi, "") || "byo-ai-workspaces";
  return `gs://${cleanBucket}/${encodeURIComponent(userId)}/${encodeURIComponent(workspaceId)}/`;
}

export class InMemoryWorkspaceMetadataStore implements WorkspaceMetadataStore {
  private readonly items = new Map<string, WorkspaceMetadata>();

  async save(meta: WorkspaceMetadata): Promise<void> {
    this.items.set(meta.id, { ...meta });
  }

  async getById(workspaceId: string): Promise<WorkspaceMetadata | null> {
    const found = this.items.get(workspaceId);
    return found ? { ...found } : null;
  }

  async listByUser(userId: string): Promise<WorkspaceMetadata[]> {
    const uid = userId.trim();
    return [...this.items.values()]
      .filter((w) => w.userId === uid && w.status !== "deleted")
      .map((w) => ({ ...w }));
  }
}

export class InMemoryWorkspaceFileSystem implements WorkspaceFileSystem {
  private readonly filesByWorkspace = new Map<
    string,
    Map<string, { data: Buffer; entry: WorkspaceFileEntry }>
  >();
  private readonly symlinksByWorkspace = new Map<string, Map<string, string>>();

  private getMap(workspaceId: string) {
    let m = this.filesByWorkspace.get(workspaceId);
    if (!m) {
      m = new Map();
      this.filesByWorkspace.set(workspaceId, m);
    }
    return m;
  }

  registerSymlink(workspaceId: string, relativePath: string, target: string): void {
    let links = this.symlinksByWorkspace.get(workspaceId);
    if (!links) {
      links = new Map();
      this.symlinksByWorkspace.set(workspaceId, links);
    }
    links.set(relativePath, target);
  }

  getSymlinkTarget(workspaceId: string, relativePath: string): string | null {
    const links = this.symlinksByWorkspace.get(workspaceId);
    if (!links) return null;
    // Check exact path or any parent directory symlink
    const parts = relativePath.split("/");
    for (let i = 1; i <= parts.length; i += 1) {
      const prefix = parts.slice(0, i).join("/");
      const target = links.get(prefix);
      if (target !== undefined) return target;
    }
    return null;
  }

  private assertNotSymlink(workspaceId: string, relativePath: string): void {
    const target = this.getSymlinkTarget(workspaceId, relativePath);
    if (target !== null) {
      throw new WorkspaceSecurityError(
        "SYMLINK_ESCAPE",
        `Symlink traversal blocked for "${relativePath}".`
      );
    }
  }

  async readFile(workspaceId: string, relativePath: string): Promise<Buffer> {
    this.assertNotSymlink(workspaceId, relativePath);
    const rec = this.getMap(workspaceId).get(relativePath);
    if (!rec) {
      throw new Error(`File "${relativePath}" not found in workspace.`);
    }
    return Buffer.from(rec.data);
  }

  async writeFile(
    workspaceId: string,
    relativePath: string,
    data: Buffer
  ): Promise<WorkspaceFileEntry> {
    this.assertNotSymlink(workspaceId, relativePath);
    const sha256 = createHash("sha256").update(data).digest("hex");
    const entry: WorkspaceFileEntry = {
      path: relativePath,
      sizeBytes: data.byteLength,
      sha256,
      updatedAt: Date.now(),
    };
    this.getMap(workspaceId).set(relativePath, {
      data: Buffer.from(data),
      entry,
    });
    return { ...entry };
  }

  async deleteFile(workspaceId: string, relativePath: string): Promise<number> {
    this.assertNotSymlink(workspaceId, relativePath);
    const m = this.getMap(workspaceId);
    const existing = m.get(relativePath);
    if (!existing) return 0;
    m.delete(relativePath);
    return existing.entry.sizeBytes;
  }

  async listFiles(workspaceId: string): Promise<WorkspaceFileEntry[]> {
    return [...this.getMap(workspaceId).values()].map((r) => ({ ...r.entry }));
  }

  async getTotalBytes(workspaceId: string): Promise<number> {
    let total = 0;
    for (const rec of this.getMap(workspaceId).values()) {
      total += rec.entry.sizeBytes;
    }
    return total;
  }

  async deleteWorkspaceFiles(workspaceId: string): Promise<void> {
    this.filesByWorkspace.delete(workspaceId);
    this.symlinksByWorkspace.delete(workspaceId);
  }
}

export class InMemoryWorkspaceSnapshotStore implements WorkspaceSnapshotStore {
  private readonly snapshots = new Map<string, WorkspaceSnapshotPayload>();

  async saveSnapshot(payload: WorkspaceSnapshotPayload): Promise<void> {
    this.snapshots.set(payload.metadata.id, {
      metadata: { ...payload.metadata },
      files: payload.files.map((f) => ({ ...f })),
    });
  }

  async getSnapshot(snapshotId: string): Promise<WorkspaceSnapshotPayload | null> {
    const found = this.snapshots.get(snapshotId);
    if (!found) return null;
    return {
      metadata: { ...found.metadata },
      files: found.files.map((f) => ({ ...f })),
    };
  }

  async findByIdempotency(
    userId: string,
    workspaceId: string,
    idempotencyKey: string
  ): Promise<WorkspaceSnapshotPayload | null> {
    for (const snap of this.snapshots.values()) {
      if (
        snap.metadata.userId === userId &&
        snap.metadata.workspaceId === workspaceId &&
        snap.metadata.idempotencyKey === idempotencyKey
      ) {
        return {
          metadata: { ...snap.metadata },
          files: snap.files.map((f) => ({ ...f })),
        };
      }
    }
    return null;
  }

  async listSnapshots(
    userId: string,
    workspaceId: string
  ): Promise<WorkspaceSnapshotMetadata[]> {
    return [...this.snapshots.values()]
      .filter(
        (s) =>
          s.metadata.userId === userId &&
          s.metadata.workspaceId === workspaceId
      )
      .map((s) => ({ ...s.metadata }));
  }
}

export function createInMemoryWorkspaceStorage(): WorkspaceStorage {
  return {
    metadata: new InMemoryWorkspaceMetadataStore(),
    fs: new InMemoryWorkspaceFileSystem(),
    snapshots: new InMemoryWorkspaceSnapshotStore(),
  };
}
