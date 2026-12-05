import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { MockSandboxRunner, type MockExecutorFn } from "../lib/dev-engine/sandbox/runner";
import { WorkspaceManager } from "../lib/dev-engine/workspace/manager";
import {
  createInMemoryHostingStorage,
  decryptProviderCredential,
  DeploymentManager,
  encryptProviderCredential,
  HostingSecurityError,
  isHostingEngineEnabled,
  redactHostingSecrets,
  toPublicProviderConnection,
  validateSafeExternalHostingUrl,
} from "../lib/hosting";

const MASTER_KEY = randomBytes(32).toString("hex");
const ENABLED_ENV = {
  DEV_ENGINE_ENABLED: "true",
  HOSTING_ENGINE_ENABLED: "true",
  HOSTING_VAULT_MASTER_KEY: MASTER_KEY,
};
const DISABLED_ENV = {
  DEV_ENGINE_ENABLED: "false",
  HOSTING_ENGINE_ENABLED: "false",
};

function setupTestHarness(opts: {
  executor?: MockExecutorFn;
  quotaOverrides?: Partial<import("../lib/hosting/types").HostingQuota>;
} = {}) {
  const workspaceManager = new WorkspaceManager({ env: ENABLED_ENV });
  const sandboxRunner = new MockSandboxRunner({
    env: ENABLED_ENV,
    executor: opts.executor,
  });
  const storage = createInMemoryHostingStorage();
  const manager = new DeploymentManager({
    storage,
    workspaceManager,
    sandboxRunner,
    env: ENABLED_ENV,
    quota: opts.quotaOverrides
      ? {
          planTier: "free",
          maxWebsites: 3,
          maxStorageBytes: 100 * 1024 * 1024,
          maxMonthlyBandwidthBytes: 5 * 1024 * 1024 * 1024,
          maxBuildMinutesPerMonth: 30,
          maxDeploymentsPerDay: 15,
          maxMemoryMb: 256,
          maxCpuCores: 0.5,
          maxBackendExecutionMs: 10_000,
          ...opts.quotaOverrides,
        }
      : undefined,
  });
  return { workspaceManager, sandboxRunner, storage, manager };
}

test("Phase 5 Hosting: feature flag defaults to false and blocks operations", async () => {
  assert.equal(isHostingEngineEnabled({}), false);
  assert.equal(isHostingEngineEnabled(DISABLED_ENV), false);

  const workspaceManager = new WorkspaceManager({ env: ENABLED_ENV });
  const sandboxRunner = new MockSandboxRunner({ env: ENABLED_ENV });
  const manager = new DeploymentManager({
    storage: createInMemoryHostingStorage(),
    workspaceManager,
    sandboxRunner,
    env: DISABLED_ENV,
  });

  await assert.rejects(() => manager.listProjects("alice"), /disabled/i);
  await assert.rejects(
    () =>
      manager.createProject({
        userId: "alice",
        workspaceId: "ws-1",
        name: "Site",
        subdomain: "mysite",
        projectType: "static",
      }),
    /disabled/i
  );
});

test("Phase 5 Hosting: enforces project ownership, non-web target rejection, and cross-user isolation", async () => {
  const { workspaceManager, manager } = setupTestHarness();
  const wsAlice = await workspaceManager.createWorkspace({
    userId: "alice",
    name: "Alice Site",
    category: "website",
  });
  await workspaceManager.writeFile(
    "alice",
    wsAlice.id,
    "index.html",
    "<h1>Hello BYO AI</h1>"
  );

  // Android / 2D / 3D games cannot be deployed as ordinary web hosting
  await assert.rejects(
    () =>
      manager.createProject({
        userId: "alice",
        workspaceId: wsAlice.id,
        name: "Game",
        subdomain: "mygame",
        projectType: "android_app" as unknown as "static",
      }),
    (err: unknown) =>
      err instanceof HostingSecurityError && err.code === "UNSUPPORTED_TARGET"
  );

  const project = await manager.createProject({
    userId: "alice",
    workspaceId: wsAlice.id,
    name: "My Shop",
    subdomain: "myshop",
    projectType: "html_css_js",
  });

  // Cross-user project read/delete/deploy denied
  await assert.rejects(
    () => manager.getProject("bob", project.id),
    (err: unknown) =>
      err instanceof HostingSecurityError && err.code === "FORBIDDEN"
  );
  await assert.rejects(
    () =>
      manager.startDeployment({
        userId: "bob",
        projectId: project.id,
        idempotencyKey: "bob-dep",
      }),
    (err: unknown) =>
      err instanceof HostingSecurityError && err.code === "FORBIDDEN"
  );
});

test("Phase 5 Hosting: encrypts provider credentials, enforces cross-user isolation, and redacts secrets", async () => {
  const conn = encryptProviderCredential({
    userId: "alice",
    providerId: "vercel",
    label: "Alice Vercel",
    plaintextToken: "vrc_super_secret_token_123456",
    env: ENABLED_ENV,
  });

  const pub = toPublicProviderConnection(conn);
  assert.equal("encryptedToken" in pub, false);
  assert.equal("iv" in pub, false);
  assert.equal("authTag" in pub, false);

  const decrypted = decryptProviderCredential(conn, "alice", ENABLED_ENV);
  assert.equal(decrypted, "vrc_super_secret_token_123456");

  assert.throws(
    () => decryptProviderCredential(conn, "bob", ENABLED_ENV),
    (err: unknown) =>
      err instanceof HostingSecurityError && err.code === "FORBIDDEN"
  );

  const redacted = redactHostingSecrets(
    "Error with Bearer vrc_super_secret_token_123456 and cf_abcdef1234567890"
  );
  assert.equal(redacted.includes("vrc_super_secret_token_123456"), false);
  assert.equal(redacted.includes("cf_abcdef1234567890"), false);
});

test("Phase 5 Hosting: runs 12-stage pipeline, enforces approval gate, idempotency, and rollback authorization", async () => {
  const { workspaceManager, manager } = setupTestHarness();
  const ws = await workspaceManager.createWorkspace({
    userId: "alice",
    name: "Next App",
    category: "web_app",
  });
  await workspaceManager.writeFile(
    "alice",
    ws.id,
    "package.json",
    JSON.stringify({ name: "app", dependencies: { next: "15.5.0", react: "19.0.0" } })
  );

  const project = await manager.createProject({
    userId: "alice",
    workspaceId: ws.id,
    name: "Alice Next",
    subdomain: "alicenext",
    projectType: "nextjs",
  });

  const dep1 = await manager.startDeployment({
    userId: "alice",
    projectId: project.id,
    idempotencyKey: "deploy-v1",
  });
  const dep1Dup = await manager.startDeployment({
    userId: "alice",
    projectId: project.id,
    idempotencyKey: "deploy-v1",
  });
  assert.equal(dep1.id, dep1Dup.id);
  assert.equal(dep1.status, "awaiting_approval");
  assert.equal(dep1.approvedByUser, false);
  assert.equal(dep1.liveUrl, undefined);

  const live1 = await manager.approveAndPublishDeployment("alice", dep1.id);
  assert.equal(live1.status, "live");
  assert.equal(live1.liveUrl, "https://alicenext.byoai.com");
  assert.equal(live1.buildResult?.frameworkDetected, "nextjs");

  // Second deployment & rollback
  const dep2 = await manager.startDeployment({
    userId: "alice",
    projectId: project.id,
    idempotencyKey: "deploy-v2",
  });
  const live2 = await manager.approveAndPublishDeployment("alice", dep2.id);
  assert.equal(live2.status, "live");

  // Cross-user rollback denied
  await assert.rejects(
    () => manager.rollbackDeployment("bob", project.id, live1.id),
    (err: unknown) =>
      err instanceof HostingSecurityError && err.code === "FORBIDDEN"
  );

  const rolled = await manager.rollbackDeployment("alice", project.id, live1.id);
  assert.equal(rolled.status, "live");
  assert.equal(rolled.rollbackFromDeploymentId, live1.id);
});

test("Phase 5 Hosting: handles build failures, cancellation, provider revocation, quotas, and SSRF", async () => {
  // 1. Build failure
  const { workspaceManager: wsMgrFail, manager: failMgr } = setupTestHarness({
    executor: async () => ({
      exitCode: 1,
      stdout: "",
      stderr: "TypeError: build failed with Bearer vrc_secret_token_999999",
    }),
  });
  const wsFail = await wsMgrFail.createWorkspace({
    userId: "alice",
    name: "Fail Site",
    category: "website",
  });
  await wsMgrFail.writeFile("alice", wsFail.id, "index.html", "<h1>x</h1>");
  const projFail = await failMgr.createProject({
    userId: "alice",
    workspaceId: wsFail.id,
    name: "Fail",
    subdomain: "failsite",
    projectType: "static",
  });
  const failedDep = await failMgr.startDeployment({
    userId: "alice",
    projectId: projFail.id,
    idempotencyKey: "fail-1",
  });
  assert.equal(failedDep.status, "failed");
  assert.equal(failedDep.error?.includes("vrc_secret_token_999999"), false);

  // 2. Cancellation & Quota & External Provider Revocation
  const { workspaceManager, manager } = setupTestHarness({
    quotaOverrides: { maxWebsites: 1, maxDeploymentsPerDay: 1 },
  });
  const ws = await workspaceManager.createWorkspace({
    userId: "alice",
    name: "Quota Site",
    category: "website",
  });
  await workspaceManager.writeFile("alice", ws.id, "index.html", "<h1>ok</h1>");

  const conn = await manager.connectProvider({
    userId: "alice",
    providerId: "vercel",
    label: "My Vercel",
    token: "vrc_valid_token_12345",
  });

  const proj = await manager.createProject({
    userId: "alice",
    workspaceId: ws.id,
    name: "Vercel Site",
    subdomain: "vsite",
    projectType: "static",
    providerId: "vercel",
    providerConnectionId: conn.id,
  });

  // Website count quota enforced
  await assert.rejects(
    () =>
      manager.createProject({
        userId: "alice",
        workspaceId: ws.id,
        name: "Second Site",
        subdomain: "vsite2",
        projectType: "static",
      }),
    (err: unknown) =>
      err instanceof HostingSecurityError && err.code === "QUOTA_EXCEEDED"
  );

  const dep = await manager.startDeployment({
    userId: "alice",
    projectId: proj.id,
    idempotencyKey: "cancel-me",
  });
  const cancelled = await manager.cancelDeployment("alice", dep.id);
  assert.equal(cancelled.status, "cancelled");

  // Revoke provider and verify publish fails
  await manager.disconnectProvider("alice", conn.id, "revoked");
  const depAfterRevoke = await manager.startDeployment({
    userId: "alice",
    projectId: proj.id,
    idempotencyKey: "after-revoke",
  });
  const failedRevoke = await manager.approveAndPublishDeployment(
    "alice",
    depAfterRevoke.id
  );
  assert.equal(failedRevoke.status, "failed");

  // 3. SSRF & DNS rebinding checks on external hosting URLs
  await assert.rejects(
    () => validateSafeExternalHostingUrl("http://example.com", { skipDnsResolution: true }),
    (err: unknown) =>
      err instanceof HostingSecurityError && err.code === "INVALID_URL"
  );
  await assert.rejects(
    () =>
      validateSafeExternalHostingUrl("https://127.0.0.1/health", {
        skipDnsResolution: true,
      }),
    (err: unknown) =>
      err instanceof HostingSecurityError && err.code === "SSRF_BLOCKED"
  );
  await assert.rejects(
    () =>
      validateSafeExternalHostingUrl("https://rebind.example.com", {
        resolveFn: async () => {
          throw new Error("Blocked private IP");
        },
      }),
    (err: unknown) =>
      err instanceof HostingSecurityError && err.code === "SSRF_BLOCKED"
  );
});
