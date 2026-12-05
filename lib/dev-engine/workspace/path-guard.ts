/**
 * Workspace Path Traversal, Symlink Escape, Archive & Secret-File Guard.
 */

import path from "node:path";

export const MAX_RELATIVE_PATH_LENGTH = 240;

const SECRET_FILE_PATTERNS: RegExp[] = [
  /(^|\/)\.env($|\.)/i,
  /(^|\/)\.envrc$/i,
  /(^|\/)\.git(\/|$)/i,
  /(^|\/)\.ssh(\/|$)/i,
  /(^|\/)\.aws(\/|$)/i,
  /(^|\/)\.gcp(\/|$)/i,
  /(^|\/)\.kube(\/|$)/i,
  /(^|\/)\.docker(\/|$)/i,
  /(^|\/)\.npmrc$/i,
  /(^|\/)\.pypirc$/i,
  /(^|\/)\.netrc$/i,
  /(^|\/)\.pgpass$/i,
  /\.(pem|key|p12|pfx|jks|keystore)$/i,
  /(^|\/)id_(rsa|ed25519|ecdsa)(\.pub)?$/i,
  /(^|\/)(credentials|service-account.*\.json|secrets?\.(json|ya?ml|toml))$/i,
];

export class WorkspaceSecurityError extends Error {
  readonly code:
    | "PATH_TRAVERSAL"
    | "SYMLINK_ESCAPE"
    | "SECRET_FILE_DENIED"
    | "INVALID_FILENAME"
    | "FORBIDDEN"
    | "LIMIT_EXCEEDED"
    | "CORRUPTED_SNAPSHOT";

  constructor(code: WorkspaceSecurityError["code"], message: string) {
    super(message);
    this.name = "WorkspaceSecurityError";
    this.code = code;
  }
}

export function isHiddenSecretPath(normalizedPath: string): boolean {
  return SECRET_FILE_PATTERNS.some((rx) => rx.test(normalizedPath));
}

/**
 * Normalizes and validates a workspace-relative POSIX path.
 * Rejects absolute paths, `..` traversal, backslashes, null bytes, and secret files.
 */
export function validateWorkspaceRelativePath(rawPath: string): string {
  if (typeof rawPath !== "string") {
    throw new WorkspaceSecurityError("INVALID_FILENAME", "File path must be a string.");
  }
  if (rawPath.includes("\0")) {
    throw new WorkspaceSecurityError("INVALID_FILENAME", "Null byte in file path is rejected.");
  }
  if (rawPath.includes("\\")) {
    throw new WorkspaceSecurityError("PATH_TRAVERSAL", "Backslashes are not allowed in workspace paths.");
  }
  if (/%2e%2e|%2f|%5c|%00/i.test(rawPath)) {
    throw new WorkspaceSecurityError(
      "PATH_TRAVERSAL",
      "Encoded path traversal or separator sequences are prohibited."
    );
  }

  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > MAX_RELATIVE_PATH_LENGTH) {
    throw new WorkspaceSecurityError("INVALID_FILENAME", "File path is empty or too long.");
  }
  if (trimmed.startsWith("/") || /^[a-zA-Z]:/.test(trimmed)) {
    throw new WorkspaceSecurityError("PATH_TRAVERSAL", "Absolute paths are prohibited.");
  }

  const segments = trimmed.split("/");
  const cleanSegments: string[] = [];
  for (const seg of segments) {
    if (!seg || seg === ".") {
      throw new WorkspaceSecurityError("INVALID_FILENAME", "Empty or '.' path segments are not allowed.");
    }
    if (seg === "..") {
      throw new WorkspaceSecurityError("PATH_TRAVERSAL", "Path traversal ('..') is prohibited.");
    }
    if (/[\u0000-\u001F\u007F]/.test(seg)) {
      throw new WorkspaceSecurityError("INVALID_FILENAME", "Control characters in filename are rejected.");
    }
    cleanSegments.push(seg);
  }

  const normalized = path.posix.normalize(cleanSegments.join("/"));
  if (normalized.startsWith("..") || path.posix.isAbsolute(normalized)) {
    throw new WorkspaceSecurityError("PATH_TRAVERSAL", "Path escapes workspace boundary.");
  }

  if (isHiddenSecretPath(normalized)) {
    throw new WorkspaceSecurityError(
      "SECRET_FILE_DENIED",
      `Access to sensitive or credential file "${normalized}" is denied by default.`
    );
  }

  return normalized;
}

/**
 * Validates an archive/zip entry path against zip-slip traversal before extraction.
 */
export function validateArchiveEntryPath(entryPath: string): string {
  return validateWorkspaceRelativePath(entryPath);
}

/**
 * Verifies that a resolved real path stays strictly inside the workspace root.
 */
export function assertWithinWorkspaceRoot(
  workspaceRootReal: string,
  targetReal: string
): void {
  const root = path.resolve(workspaceRootReal);
  const target = path.resolve(targetReal);
  const rel = path.relative(root, target);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new WorkspaceSecurityError(
      "SYMLINK_ESCAPE",
      "Resolved path escapes workspace root boundary."
    );
  }
}
