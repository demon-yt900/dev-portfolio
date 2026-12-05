/**
 * Workspace Snapshot & Recovery Helpers (Checksum Integrity & Ownership).
 */

import { createHash, randomUUID } from "node:crypto";
import { validateArchiveEntryPath, WorkspaceSecurityError } from "./path-guard";
import type {
  WorkspaceSnapshotMetadata,
  WorkspaceSnapshotPayload,
  WorkspaceStorage,
} from "./types";

export const DEFAULT_MAX_SNAPSHOT_BYTES = 25 * 1024 * 1024; // 25 MB

export function computeSnapshotChecksum(
  files: Array<{ path: string; contentBase64: string; sha256: string }>
): string {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const hash = createHash("sha256");
  for (const f of sorted) {
    hash.update(`${f.path}:${f.sha256}:${f.contentBase64.length}\n`, "utf8");
  }
  return hash.digest("hex");
}

export async function createWorkspaceSnapshot(opts: {
  storage: WorkspaceStorage;
  userId: string;
  workspaceId: string;
  idempotencyKey: string;
  maxSnapshotBytes?: number;
  now?: number;
}): Promise<WorkspaceSnapshotMetadata> {
  const idempotencyKey = opts.idempotencyKey.trim();
  if (!idempotencyKey) {
    throw new WorkspaceSecurityError(
      "INVALID_FILENAME",
      "Snapshot idempotencyKey must be a non-empty string."
    );
  }
  const existing = await opts.storage.snapshots.findByIdempotency(
    opts.userId,
    opts.workspaceId,
    idempotencyKey
  );
  if (existing) {
    return existing.metadata;
  }

  const entries = await opts.storage.fs.listFiles(opts.workspaceId);
  const maxBytes = opts.maxSnapshotBytes ?? DEFAULT_MAX_SNAPSHOT_BYTES;
  let totalBytes = 0;
  const files: WorkspaceSnapshotPayload["files"] = [];

  for (const entry of entries) {
    totalBytes += entry.sizeBytes;
    if (totalBytes > maxBytes) {
      throw new WorkspaceSecurityError(
        "LIMIT_EXCEEDED",
        `Workspace snapshot exceeds ${maxBytes} bytes.`
      );
    }
    const buf = await opts.storage.fs.readFile(opts.workspaceId, entry.path);
    files.push({
      path: entry.path,
      contentBase64: buf.toString("base64"),
      sha256: entry.sha256,
    });
  }

  const metadata: WorkspaceSnapshotMetadata = {
    id: randomUUID(),
    workspaceId: opts.workspaceId,
    userId: opts.userId,
    idempotencyKey,
    fileCount: files.length,
    totalBytes,
    checksumSha256: computeSnapshotChecksum(files),
    createdAt: opts.now ?? Date.now(),
  };

  await opts.storage.snapshots.saveSnapshot({ metadata, files });
  return metadata;
}

export async function restoreWorkspaceSnapshot(opts: {
  storage: WorkspaceStorage;
  userId: string;
  targetWorkspaceId: string;
  snapshotId: string;
}): Promise<{ restoredFiles: number; totalBytes: number }> {
  const payload = await opts.storage.snapshots.getSnapshot(opts.snapshotId);
  if (!payload) {
    throw new Error("Snapshot not found.");
  }
  if (payload.metadata.userId !== opts.userId.trim()) {
    throw new WorkspaceSecurityError(
      "FORBIDDEN",
      "Forbidden: cannot restore another user's snapshot."
    );
  }
  if (payload.metadata.workspaceId !== opts.targetWorkspaceId) {
    throw new WorkspaceSecurityError(
      "FORBIDDEN",
      "Snapshot belongs to a different workspace."
    );
  }

  const expectedChecksum = computeSnapshotChecksum(payload.files);
  if (expectedChecksum !== payload.metadata.checksumSha256) {
    throw new WorkspaceSecurityError(
      "CORRUPTED_SNAPSHOT",
      "Snapshot checksum verification failed."
    );
  }

  // Validate all file paths and per-file SHA-256 before mutating workspace
  const decoded: Array<{ path: string; buf: Buffer }> = [];
  let totalBytes = 0;
  for (const f of payload.files) {
    const safePath = validateArchiveEntryPath(f.path);
    const buf = Buffer.from(f.contentBase64, "base64");
    const actualSha = createHash("sha256").update(buf).digest("hex");
    if (actualSha !== f.sha256) {
      throw new WorkspaceSecurityError(
        "CORRUPTED_SNAPSHOT",
        `Corrupted file "${safePath}" in snapshot.`
      );
    }
    totalBytes += buf.byteLength;
    decoded.push({ path: safePath, buf });
  }

  if (
    decoded.length !== payload.metadata.fileCount ||
    totalBytes !== payload.metadata.totalBytes
  ) {
    throw new WorkspaceSecurityError(
      "CORRUPTED_SNAPSHOT",
      "Snapshot metadata counts do not match payload."
    );
  }

  await opts.storage.fs.deleteWorkspaceFiles(opts.targetWorkspaceId);
  for (const item of decoded) {
    await opts.storage.fs.writeFile(opts.targetWorkspaceId, item.path, item.buf);
  }

  return { restoredFiles: decoded.length, totalBytes };
}
