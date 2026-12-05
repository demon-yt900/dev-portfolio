/**
 * Phase 5 Local Hosting Runtime Container.
 *
 * Reuses Phase 4 WorkspaceManager & MockSandboxRunner via `createPhase4Runtime()`
 * and wires in-memory HostingStorage, DeploymentManager, and DomainManager.
 */

import { createPhase4Runtime } from "../dev-engine/runtime";
import { DomainManager } from "./domains/manager";
import { DeploymentManager } from "./manager";
import { createInMemoryHostingStorage, type HostingStorage } from "./storage/store";

export type Phase5HostingRuntime = {
  storage: HostingStorage;
  deploymentManager: DeploymentManager;
  domainManager: DomainManager;
};

let cachedHostingRuntime: Phase5HostingRuntime | null = null;

export function createPhase5HostingRuntime(
  env: Record<string, string | undefined> = process.env
): Phase5HostingRuntime {
  const phase4 = createPhase4Runtime(env);
  const storage = createInMemoryHostingStorage();
  const deploymentManager = new DeploymentManager({
    storage,
    workspaceManager: phase4.workspaceManager,
    sandboxRunner: phase4.sandboxRunner,
    env,
  });
  const domainManager = new DomainManager({ storage, env });

  return {
    storage,
    deploymentManager,
    domainManager,
  };
}

export function getPhase5HostingRuntime(): Phase5HostingRuntime {
  if (!cachedHostingRuntime) {
    cachedHostingRuntime = createPhase5HostingRuntime();
  }
  return cachedHostingRuntime;
}
