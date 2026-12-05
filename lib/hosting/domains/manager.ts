/**
 * Phase 5: Custom Domain & Revenue Margin Foundation.
 *
 * IMPORTANT: No real domain registrar, payment gateway, or DNS provider is
 * connected in Phase 5. Registration/renewal adapters are interface contracts
 * and mock stubs that never claim real domain purchases.
 */

import { randomBytes, randomUUID } from "node:crypto";
import { assertHostingEngineEnabled } from "../feature-flag";
import {
  HostingSecurityError,
  validateCustomDomainName,
} from "../security/policy";
import type { HostingStorage } from "../storage/store";
import type { DomainRecord } from "../types";

export type DomainMarginBreakdown = {
  customerPriceUsd: number;
  registrarCostUsd: number;
  applicableFeesUsd: number;
  netMarginUsd: number;
  marginPercent: number;
};

/**
 * Calculates net domain margin after subtracting registrar wholesale cost
 * and payment/ICANN fees. Never treats gross customer price as profit.
 */
export function calculateDomainMargin(opts: {
  customerPriceUsd: number;
  registrarCostUsd: number;
  applicableFeesUsd?: number;
}): DomainMarginBreakdown {
  const customerPriceUsd = Math.max(0, Number(opts.customerPriceUsd.toFixed(2)));
  const registrarCostUsd = Math.max(0, Number(opts.registrarCostUsd.toFixed(2)));
  const applicableFeesUsd = Math.max(
    0,
    Number((opts.applicableFeesUsd ?? 0).toFixed(2))
  );
  const netMarginUsd = Number(
    (customerPriceUsd - registrarCostUsd - applicableFeesUsd).toFixed(2)
  );
  const marginPercent =
    customerPriceUsd > 0
      ? Number(((netMarginUsd / customerPriceUsd) * 100).toFixed(2))
      : 0;

  return {
    customerPriceUsd,
    registrarCostUsd,
    applicableFeesUsd,
    netMarginUsd,
    marginPercent,
  };
}

export interface DomainRegistrationAdapter {
  readonly isMock: boolean;
  quoteDomain(domain: string): Promise<{
    available: boolean;
    registrarCostUsd: number;
    applicableFeesUsd: number;
    suggestedCustomerPriceUsd: number;
  }>;
  registerDomain(input: {
    domain: string;
    userId: string;
    years: number;
  }): Promise<{
    registered: boolean;
    reason?: string;
    renewsAt?: number;
  }>;
}

export interface DomainRenewalAdapter {
  readonly isMock: boolean;
  renewDomain(input: {
    domain: string;
    userId: string;
    years: number;
  }): Promise<{
    renewed: boolean;
    reason?: string;
    newRenewsAt?: number;
  }>;
}

export class MockDomainRegistrarAdapter
  implements DomainRegistrationAdapter, DomainRenewalAdapter
{
  readonly isMock = true;

  async quoteDomain(_domain: string) {
    return {
      available: false,
      registrarCostUsd: 10.5,
      applicableFeesUsd: 0.75,
      suggestedCustomerPriceUsd: 14.99,
    };
  }

  async registerDomain(): Promise<{
    registered: boolean;
    reason?: string;
  }> {
    return {
      registered: false,
      reason:
        "Live domain registration is disabled in Phase 5 (no registrar or payment gateway configured).",
    };
  }

  async renewDomain(): Promise<{
    renewed: boolean;
    reason?: string;
  }> {
    return {
      renewed: false,
      reason:
        "Live domain renewal is disabled in Phase 5 (no registrar or payment gateway configured).",
    };
  }
}

export type DnsTxtLookupFn = (domainRecordName: string) => Promise<string[]>;

export class DomainManager {
  private readonly storage: HostingStorage;
  private readonly env: Record<string, string | undefined>;
  private readonly registrar: DomainRegistrationAdapter & DomainRenewalAdapter;
  private readonly dnsTxtLookup?: DnsTxtLookupFn;

  constructor(opts: {
    storage: HostingStorage;
    env?: Record<string, string | undefined>;
    registrar?: DomainRegistrationAdapter & DomainRenewalAdapter;
    dnsTxtLookup?: DnsTxtLookupFn;
  }) {
    this.storage = opts.storage;
    this.env = opts.env ?? process.env;
    this.registrar = opts.registrar ?? new MockDomainRegistrarAdapter();
    this.dnsTxtLookup = opts.dnsTxtLookup;
  }

  private assertEnabled(): void {
    assertHostingEngineEnabled(this.env);
  }

  async attachExternalDomain(input: {
    userId: string;
    projectId: string;
    domain: string;
    registrarCostUsd?: number;
    applicableFeesUsd?: number;
    customerPriceUsd?: number;
    renewsAt?: number;
    now?: number;
  }): Promise<DomainRecord> {
    this.assertEnabled();
    const userId = input.userId.trim();
    const project = await this.storage.projects.getById(input.projectId);
    if (!project || project.status === "deleted") {
      throw new HostingSecurityError("NOT_FOUND", "Hosting project not found.");
    }
    if (project.userId !== userId) {
      throw new HostingSecurityError(
        "FORBIDDEN",
        "Forbidden: cannot attach domain to another user's project."
      );
    }

    const cleanDomain = validateCustomDomainName(input.domain);
    const existing = await this.storage.domains.findByDomainName(cleanDomain);
    if (existing) {
      throw new HostingSecurityError(
        "CONFLICT",
        `Domain "${cleanDomain}" is already bound to a project.`
      );
    }

    const now = input.now ?? Date.now();
    const token = `byoai-verify=${randomBytes(12).toString("hex")}`;
    const margin =
      input.customerPriceUsd !== undefined && input.registrarCostUsd !== undefined
        ? calculateDomainMargin({
            customerPriceUsd: input.customerPriceUsd,
            registrarCostUsd: input.registrarCostUsd,
            applicableFeesUsd: input.applicableFeesUsd,
          })
        : undefined;

    const record: DomainRecord = {
      id: randomUUID(),
      userId,
      projectId: project.id,
      domain: cleanDomain,
      ownershipType: "external_byod",
      verification: {
        method: "dns_txt",
        recordName: `_byoai-verification.${cleanDomain}`,
        recordValue: token,
        verified: false,
      },
      dnsConfigured: false,
      sslStatus: "pending_dns",
      registrarCostUsd: margin?.registrarCostUsd,
      applicableFeesUsd: margin?.applicableFeesUsd,
      customerPriceUsd: margin?.customerPriceUsd,
      netMarginUsd: margin?.netMarginUsd,
      renewsAt: input.renewsAt,
      isMock: this.registrar.isMock,
      createdAt: now,
      updatedAt: now,
    };

    await this.storage.domains.save(record);
    if (!project.customDomains.includes(cleanDomain)) {
      project.customDomains.push(cleanDomain);
      project.updatedAt = now;
      await this.storage.projects.save(project);
    }

    this.storage.auditEvents.push({
      eventType: "domain_added",
      userId,
      resourceId: record.id,
      timestamp: now,
      details: { domain: cleanDomain, projectId: project.id },
    });

    return record;
  }

  async verifyDomainOwnership(
    userId: string,
    domainId: string,
    now = Date.now()
  ): Promise<DomainRecord> {
    this.assertEnabled();
    const record = await this.storage.domains.getById(domainId);
    if (!record) {
      throw new HostingSecurityError("NOT_FOUND", "Domain record not found.");
    }
    if (record.userId !== userId.trim()) {
      throw new HostingSecurityError(
        "FORBIDDEN",
        "Forbidden: cross-user domain verification denied."
      );
    }

    if (!this.dnsTxtLookup) {
      throw new HostingSecurityError(
        "CONFLICT",
        "DNS TXT lookup adapter is not configured in Phase 5 mock mode."
      );
    }

    const txtValues = await this.dnsTxtLookup(record.verification.recordName);
    const matched = txtValues.some(
      (v) => v.trim() === record.verification.recordValue
    );
    if (!matched) {
      return record;
    }

    record.verification.verified = true;
    record.verification.verifiedAt = now;
    record.dnsConfigured = true;
    record.sslStatus = "active";
    record.updatedAt = now;
    await this.storage.domains.save(record);

    this.storage.auditEvents.push({
      eventType: "domain_verified",
      userId: record.userId,
      resourceId: record.id,
      timestamp: now,
      details: { domain: record.domain },
    });

    return record;
  }

  async listDomains(userId: string, projectId?: string): Promise<DomainRecord[]> {
    this.assertEnabled();
    return this.storage.domains.listByUser(userId.trim(), projectId);
  }
}
