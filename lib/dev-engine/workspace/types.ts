/**
 * Phase 4: BYO AI Workspace & Storage Abstractions
 *
 * Separates workspace metadata, filesystem operations, and snapshot storage
 * so local/mock adapters can be swapped for GCS + Neon in production without
 * changing business logic or security invariants.
 */

export type ProjectCategory =
  | "website"
  | "web_app"
  | "android_app"
  | "backend_api"
  | "game_2d"
  | "game_3d"
  | "general_software";

export type WorkspaceStatus = "active" | "archived" | "deleted";

export type WorkspaceMetadata = {
  id: string;
  userId: string;
  name: string;
  category: ProjectCategory;
  gcsPrefix: string; // e.g. gs://<bucket>/<userId>/<workspaceId>/
  storageBytes: number;
  status: WorkspaceStatus;
  createdAt: number;
  updatedAt: number;
  lastActiveAt: number;
};

export type WorkspaceFileEntry = {
  path: string;
  sizeBytes: number;
  sha256: string;
  updatedAt: number;
};

export type WorkspaceSnapshotMetadata = {
  id: string;
  workspaceId: string;
  userId: string;
  idempotencyKey: string;
  fileCount: number;
  totalBytes: number;
  checksumSha256: string;
  createdAt: number;
};

export type WorkspaceSnapshotPayload = {
  metadata: WorkspaceSnapshotMetadata;
  files: Array<{ path: string; contentBase64: string; sha256: string }>;
};

export type WorkspaceAuditEvent = {
  eventType:
    | "workspace_created"
    | "workspace_archived"
    | "workspace_deleted"
    | "file_written"
    | "file_deleted"
    | "snapshot_created"
    | "snapshot_restored";
  userId: string;
  workspaceId: string;
  timestamp: number;
  details: Record<string, unknown>;
};

export interface WorkspaceMetadataStore {
  save(meta: WorkspaceMetadata): Promise<void>;
  getById(workspaceId: string): Promise<WorkspaceMetadata | null>;
  listByUser(userId: string): Promise<WorkspaceMetadata[]>;
}

export interface WorkspaceFileSystem {
  readFile(workspaceId: string, relativePath: string): Promise<Buffer>;
  writeFile(workspaceId: string, relativePath: string, data: Buffer): Promise<WorkspaceFileEntry>;
  deleteFile(workspaceId: string, relativePath: string): Promise<number>;
  listFiles(workspaceId: string): Promise<WorkspaceFileEntry[]>;
  getTotalBytes(workspaceId: string): Promise<number>;
  deleteWorkspaceFiles(workspaceId: string): Promise<void>;
  /** Registers a simulated symlink for security testing (rejected by path/symlink guards). */
  registerSymlink?(workspaceId: string, relativePath: string, target: string): void;
  getSymlinkTarget?(workspaceId: string, relativePath: string): string | null;
}

export interface WorkspaceSnapshotStore {
  saveSnapshot(payload: WorkspaceSnapshotPayload): Promise<void>;
  getSnapshot(snapshotId: string): Promise<WorkspaceSnapshotPayload | null>;
  findByIdempotency(
    userId: string,
    workspaceId: string,
    idempotencyKey: string
  ): Promise<WorkspaceSnapshotPayload | null>;
  listSnapshots(userId: string, workspaceId: string): Promise<WorkspaceSnapshotMetadata[]>;
}

export type WorkspaceStorage = {
  metadata: WorkspaceMetadataStore;
  fs: WorkspaceFileSystem;
  snapshots: WorkspaceSnapshotStore;
};
