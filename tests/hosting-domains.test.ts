import assert from "node:assert/strict";
import test from "node:test";
import { MockSandboxRunner } from "../lib/dev-engine/sandbox/runner";
import { WorkspaceManager } from "../lib/dev-engine/workspace/manager";
import {
  calculateDomainMargin,
  createInMemoryHostingStorage,
  DeploymentManager,
  DomainManager,
  HostingSecurityError,
  MockDomainRegistrarAdapter,
} from "../lib/hosting";

const ENABLED_ENV = {
  DEV_ENGINE_ENABLED: "true",
  HOSTING_ENGINE_ENABLED: "true",
};

test("Phase 5 Domains: enforces ownership, DNS TXT verification, and cross-user isolation", async () => {
  const workspaceManager = new WorkspaceManager({ env: ENABLED_ENV });
  const sandboxRunner = new MockSandboxRunner({ env: ENABLED_ENV });
  const storage = createInMemoryHostingStorage();
  const deploymentManager = new DeploymentManager({
    storage,
    workspaceManager,
    sandboxRunner,
    env: ENABLED_ENV,
  });

  const ws = await workspaceManager.createWorkspace({
    userId: "alice",
    name: "Domain Site",
    category: "website",
  });
  const project = await deploymentManager.createProject({
    userId: "alice",
    workspaceId: ws.id,
    name: "Domain Site",
    subdomain: "domainsite",
    projectType: "static",
  });

  let txtToken = "";
  const domainManager = new DomainManager({
    storage,
    env: ENABLED_ENV,
    dnsTxtLookup: async () => [txtToken],
  });

  // Cannot attach byoai.com or localhost as custom domain
  await assert.rejects(
    () =>
      domainManager.attachExternalDomain({
        userId: "alice",
        projectId: project.id,
        domain: "evil.byoai.com",
      }),
    (err: unknown) =>
      err instanceof HostingSecurityError && err.code === "INVALID_DOMAIN"
  );

  // Cross-user attach denied
  await assert.rejects(
    () =>
      domainManager.attachExternalDomain({
        userId: "bob",
        projectId: project.id,
        domain: "bobshop.com",
      }),
    (err: unknown) =>
      err instanceof HostingSecurityError && err.code === "FORBIDDEN"
  );

  const dom = await domainManager.attachExternalDomain({
    userId: "alice",
    projectId: project.id,
    domain: "aliceshop.com",
  });
  assert.equal(dom.verification.verified, false);
  assert.equal(dom.sslStatus, "pending_dns");

  // Cross-user verification denied
  await assert.rejects(
    () => domainManager.verifyDomainOwnership("bob", dom.id),
    (err: unknown) =>
      err instanceof HostingSecurityError && err.code === "FORBIDDEN"
  );

  // Verification fails if TXT doesn't match, succeeds when it matches
  const unverified = await domainManager.verifyDomainOwnership("alice", dom.id);
  assert.equal(unverified.verification.verified, false);

  txtToken = dom.verification.recordValue;
  const verified = await domainManager.verifyDomainOwnership("alice", dom.id);
  assert.equal(verified.verification.verified, true);
  assert.equal(verified.sslStatus, "active");
});

test("Phase 5 Domains: calculates net margin honestly and never fakes live domain registration", async () => {
  const margin = calculateDomainMargin({
    customerPriceUsd: 14.99,
    registrarCostUsd: 10.5,
    applicableFeesUsd: 0.75,
  });

  assert.equal(margin.customerPriceUsd, 14.99);
  assert.equal(margin.registrarCostUsd, 10.5);
  assert.equal(margin.applicableFeesUsd, 0.75);
  assert.equal(margin.netMarginUsd, 3.74);

  const registrar = new MockDomainRegistrarAdapter();
  const regRes = await registrar.registerDomain();
  assert.equal(regRes.registered, false);
  const renewRes = await registrar.renewDomain();
  assert.equal(renewRes.renewed, false);
});
