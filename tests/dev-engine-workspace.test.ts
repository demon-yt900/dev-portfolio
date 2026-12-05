import assert from "node:assert/strict";
import test from "node:test";
import {
  assertWithinWorkspaceRoot,
  createInMemoryWorkspaceStorage,
  validateArchiveEntryPath,
  validateWorkspaceRelativePath,
  WorkspaceManager,
  WorkspaceSecurityError,
} from "../lib/dev-engine/workspace";

const ENABLED_ENV = { DEV_ENGINE_ENABLED: "true" };
const DISABLED_ENV = { DEV_ENGINE_ENABLED: "false" };

test("Phase 4 Workspace: blocks all operations when DEV_ENGINE_ENABLED=false", async () => {
  const mgr = new WorkspaceManager({ env: DISABLED_ENV });
  await assert.rejects(
    () =>
      mgr.createWorkspace({
        userId: "user-1",
        name: "My App",
        category: "web_app",
      }),
    /disabled/i
  );
  await assert.rejects(() => mgr.listWorkspaces("user-1"), /disabled/i);
});

test("Phase 4 Workspace: enforces strict user ownership and cross-user isolation", async () => {
  const mgr = new WorkspaceManager({ env: ENABLED_ENV });
  const ws = await mgr.createWorkspace({
    userId: "alice",
    name: "Alice App",
    category: "web_app",
  });

  await mgr.writeFile("alice", ws.id, "src/index.ts", "console.log('hi');");

  await assert.rejects(
    () => mgr.inspectWorkspace("bob", ws.id),
    (err: unknown) =>
      err instanceof WorkspaceSecurityError && err.code === "FORBIDDEN"
  );
  await assert.rejects(
    () => mgr.readFile("bob", ws.id, "src/index.ts"),
    (err: unknown) =>
      err instanceof WorkspaceSecurityError && err.code === "FORBIDDEN"
  );
  await assert.rejects(
    () => mgr.writeFile("bob", ws.id, "src/evil.ts", "hack"),
    (err: unknown) =>
      err instanceof WorkspaceSecurityError && err.code === "FORBIDDEN"
  );
  await assert.rejects(
    () => mgr.deleteWorkspace("bob", ws.id),
    (err: unknown) =>
      err instanceof WorkspaceSecurityError && err.code === "FORBIDDEN"
  );

  const bobList = await mgr.listWorkspaces("bob");
  assert.equal(bobList.length, 0);
});

test("Phase 4 Workspace: blocks path traversal, encoded traversal, and zip-slip", () => {
  const badPaths = [
    "../etc/passwd",
    "src/../../secret.txt",
    "/etc/passwd",
    "C:\\Windows\\System32\\cmd.exe",
    "src\\index.ts",
    "foo\0bar.txt",
    "%2e%2e/etc/passwd",
    "src/%2e%2e%2fsecret",
    "./relative.txt",
  ];

  for (const p of badPaths) {
    assert.throws(
      () => validateWorkspaceRelativePath(p),
      WorkspaceSecurityError,
      `Expected path "${p}" to be rejected`
    );
    assert.throws(
      () => validateArchiveEntryPath(p),
      WorkspaceSecurityError,
      `Expected archive entry "${p}" to be rejected`
    );
  }

  assert.equal(validateWorkspaceRelativePath("src/app/page.tsx"), "src/app/page.tsx");
});

test("Phase 4 Workspace: blocks symlink escapes via realpath guard and simulated symlinks", async () => {
  assert.throws(
    () => assertWithinWorkspaceRoot("/workspaces/u1/w1", "/workspaces/u1/w2/secret.txt"),
    (err: unknown) =>
      err instanceof WorkspaceSecurityError && err.code === "SYMLINK_ESCAPE"
  );
  assert.throws(
    () => assertWithinWorkspaceRoot("/workspaces/u1/w1", "/etc/passwd"),
    (err: unknown) =>
      err instanceof WorkspaceSecurityError && err.code === "SYMLINK_ESCAPE"
  );
  assert.doesNotThrow(() =>
    assertWithinWorkspaceRoot("/workspaces/u1/w1", "/workspaces/u1/w1/src/app.ts")
  );

  const storage = createInMemoryWorkspaceStorage();
  const mgr = new WorkspaceManager({ storage, env: ENABLED_ENV });
  const ws = await mgr.createWorkspace({
    userId: "alice",
    name: "Symlink Test",
    category: "backend_api",
  });

  storage.fs.registerSymlink?.(ws.id, "escape", "/etc/passwd");
  await assert.rejects(
    () => mgr.readFile("alice", ws.id, "escape/shadow"),
    (err: unknown) =>
      err instanceof WorkspaceSecurityError && err.code === "SYMLINK_ESCAPE"
  );
  await assert.rejects(
    () => mgr.writeFile("alice", ws.id, "escape", "data"),
    (err: unknown) =>
      err instanceof WorkspaceSecurityError && err.code === "SYMLINK_ESCAPE"
  );
});

test("Phase 4 Workspace: denies hidden secret and credential files by default", async () => {
  const mgr = new WorkspaceManager({ env: ENABLED_ENV });
  const ws = await mgr.createWorkspace({
    userId: "alice",
    name: "Secrets Test",
    category: "web_app",
  });

  const secretPaths = [
    ".env",
    ".env.local",
    "apps/web/.env.production",
    ".envrc",
    ".git/config",
    ".ssh/id_rsa",
    ".aws/credentials",
    ".kube/config",
    "certs/server.pem",
    "keys/private.key",
    "service-account-prod.json",
  ];

  for (const sp of secretPaths) {
    await assert.rejects(
      () => mgr.writeFile("alice", ws.id, sp, "SECRET=123"),
      (err: unknown) =>
        err instanceof WorkspaceSecurityError &&
        err.code === "SECRET_FILE_DENIED",
      `Expected secret path "${sp}" to be denied`
    );
  }
});

test("Phase 4 Workspace: enforces per-file, per-workspace storage, and workspace count limits", async () => {
  const mgr = new WorkspaceManager({
    env: ENABLED_ENV,
    maxFileBytes: 100,
    maxWorkspaceBytes: 150,
    maxWorkspacesPerUser: 2,
  });

  const ws1 = await mgr.createWorkspace({
    userId: "alice",
    name: "WS1",
    category: "website",
  });
  await mgr.createWorkspace({
    userId: "alice",
    name: "WS2",
    category: "website",
  });

  await assert.rejects(
    () =>
      mgr.createWorkspace({
        userId: "alice",
        name: "WS3",
        category: "website",
      }),
    (err: unknown) =>
      err instanceof WorkspaceSecurityError && err.code === "LIMIT_EXCEEDED"
  );

  await assert.rejects(
    () => mgr.writeFile("alice", ws1.id, "big.txt", "a".repeat(101)),
    (err: unknown) =>
      err instanceof WorkspaceSecurityError && err.code === "LIMIT_EXCEEDED"
  );

  await mgr.writeFile("alice", ws1.id, "a.txt", "a".repeat(80));
  await assert.rejects(
    () => mgr.writeFile("alice", ws1.id, "b.txt", "b".repeat(71)),
    (err: unknown) =>
      err instanceof WorkspaceSecurityError && err.code === "LIMIT_EXCEEDED"
  );
});

test("Phase 4 Snapshot: verifies SHA-256 integrity, idempotency, and ownership", async () => {
  const storage = createInMemoryWorkspaceStorage();
  const mgr = new WorkspaceManager({ storage, env: ENABLED_ENV });
  const ws1 = await mgr.createWorkspace({
    userId: "alice",
    name: "Snap WS",
    category: "web_app",
  });
  const ws2 = await mgr.createWorkspace({
    userId: "bob",
    name: "Bob WS",
    category: "web_app",
  });

  await mgr.writeFile("alice", ws1.id, "src/app.ts", "export const v = 1;");
  const snap1 = await mgr.createSnapshot("alice", ws1.id, "snap-key-1");
  const snap1Dup = await mgr.createSnapshot("alice", ws1.id, "snap-key-1");
  assert.equal(snap1.id, snap1Dup.id);

  // Modify file, then restore
  await mgr.writeFile("alice", ws1.id, "src/app.ts", "export const v = 2;");
  const restored = await mgr.restoreSnapshot("alice", ws1.id, snap1.id);
  assert.equal(restored.restoredFiles, 1);
  const content = (await mgr.readFile("alice", ws1.id, "src/app.ts")).toString(
    "utf8"
  );
  assert.equal(content, "export const v = 1;");

  // Cross-user restore denied
  await assert.rejects(
    () => mgr.restoreSnapshot("bob", ws2.id, snap1.id),
    (err: unknown) =>
      err instanceof WorkspaceSecurityError && err.code === "FORBIDDEN"
  );

  // Corrupted snapshot rejected
  const rawSnap = await storage.snapshots.getSnapshot(snap1.id);
  assert.ok(rawSnap);
  rawSnap.files[0].contentBase64 = Buffer.from("tampered", "utf8").toString(
    "base64"
  );
  await storage.snapshots.saveSnapshot(rawSnap);

  await assert.rejects(
    () => mgr.restoreSnapshot("alice", ws1.id, snap1.id),
    (err: unknown) =>
      err instanceof WorkspaceSecurityError &&
      err.code === "CORRUPTED_SNAPSHOT"
  );
});
