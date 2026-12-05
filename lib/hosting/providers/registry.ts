/**
 * Phase 5: Extensible Hosting Provider Registry.
 */

import { HostingSecurityError } from "../security/policy";
import type {
  DeploymentAdapter,
  HostingProvider,
  HostingProviderId,
} from "../types";
import { ByoAiInternalHostingAdapter } from "./byoai-internal";
import {
  CloudflareHostingAdapter,
  VercelHostingAdapter,
} from "./external";

export class HostingProviderRegistry {
  private readonly adapters = new Map<HostingProviderId, DeploymentAdapter>();

  constructor(adapters?: DeploymentAdapter[]) {
    const defaults = adapters ?? [
      new ByoAiInternalHostingAdapter(),
      new VercelHostingAdapter(),
      new CloudflareHostingAdapter(),
    ];
    for (const adapter of defaults) {
      this.adapters.set(adapter.provider.id, adapter);
    }
  }

  register(adapter: DeploymentAdapter): void {
    this.adapters.set(adapter.provider.id, adapter);
  }

  getAdapter(providerId: HostingProviderId): DeploymentAdapter {
    const found = this.adapters.get(providerId);
    if (!found) {
      throw new HostingSecurityError(
        "UNSUPPORTED_TARGET",
        `Hosting provider "${providerId}" is not registered.`
      );
    }
    return found;
  }

  listProviders(): HostingProvider[] {
    return [...this.adapters.values()].map((a) => ({ ...a.provider }));
  }
}
