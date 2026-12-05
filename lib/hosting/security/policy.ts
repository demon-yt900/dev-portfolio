/**
 * Phase 5: Hosting Security Policy, Subdomain/Domain Validation & SSRF Guard.
 *
 * Reuses `lib/ssrf.ts` for IP/hostname & DNS-rebinding checks.
 */

import net from "node:net";
import {
  blockedHostname,
  isPrivateIp,
  resolvePublic,
  validateUrl,
} from "../../ssrf";
import type { HostingProjectType, HostingSecurityPolicy } from "../types";

export const DEFAULT_HOSTING_SECURITY_POLICY: HostingSecurityPolicy = {
  requireApprovalBeforePublish: true,
  allowExternalProviderUrlsOnlyHttps: true,
  blockPrivateNetworkTargets: true,
  maxBuildTimeoutMs: 60_000,
  maxLogEntriesPerDeployment: 200,
  maxArtifactBytes: 25 * 1024 * 1024,
};

const RESERVED_SUBDOMAINS = new Set([
  "www",
  "api",
  "admin",
  "app",
  "auth",
  "byoai",
  "mail",
  "smtp",
  "ns1",
  "ns2",
  "static",
  "cdn",
  "status",
  "dashboard",
  "hosting",
  "dev",
  "docs",
]);

const SUBDOMAIN_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])?$/;
const DOMAIN_REGEX =
  /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

const SUPPORTED_WEB_PROJECT_TYPES = new Set<HostingProjectType>([
  "html_css_js",
  "react",
  "nextjs",
  "static",
  "backend_api",
  "fullstack",
]);

export class HostingSecurityError extends Error {
  readonly code:
    | "FORBIDDEN"
    | "SSRF_BLOCKED"
    | "INVALID_URL"
    | "INVALID_SUBDOMAIN"
    | "INVALID_DOMAIN"
    | "UNSUPPORTED_TARGET"
    | "QUOTA_EXCEEDED"
    | "NOT_FOUND"
    | "CONFLICT"
    | "CREDENTIAL_ERROR";

  constructor(code: HostingSecurityError["code"], message: string) {
    super(message);
    this.name = "HostingSecurityError";
    this.code = code;
  }
}

export function validateHostingSubdomain(raw: string): string {
  const clean = (raw || "").trim().toLowerCase();
  if (!SUBDOMAIN_REGEX.test(clean)) {
    throw new HostingSecurityError(
      "INVALID_SUBDOMAIN",
      "Subdomain must be 3-32 lowercase alphanumeric characters or hyphens."
    );
  }
  if (RESERVED_SUBDOMAINS.has(clean)) {
    throw new HostingSecurityError(
      "INVALID_SUBDOMAIN",
      `Subdomain "${clean}" is reserved.`
    );
  }
  return clean;
}

export function validateCustomDomainName(raw: string): string {
  const clean = (raw || "").trim().toLowerCase().replace(/\.$/, "");
  if (!DOMAIN_REGEX.test(clean)) {
    throw new HostingSecurityError(
      "INVALID_DOMAIN",
      "Invalid custom domain format."
    );
  }
  if (
    clean === "byoai.com" ||
    clean.endsWith(".byoai.com") ||
    blockedHostname(clean)
  ) {
    throw new HostingSecurityError(
      "INVALID_DOMAIN",
      `Domain "${clean}" cannot be attached as an external custom domain.`
    );
  }
  return clean;
}

export function assertSupportedWebProjectType(
  projectType: string
): HostingProjectType {
  if (
    projectType === "android_app" ||
    projectType === "game_2d" ||
    projectType === "game_3d"
  ) {
    throw new HostingSecurityError(
      "UNSUPPORTED_TARGET",
      `Project type "${projectType}" requires a dedicated future build/distribution target and cannot be deployed as ordinary web hosting.`
    );
  }
  if (!SUPPORTED_WEB_PROJECT_TYPES.has(projectType as HostingProjectType)) {
    throw new HostingSecurityError(
      "UNSUPPORTED_TARGET",
      `Unsupported hosting project type "${projectType}".`
    );
  }
  return projectType as HostingProjectType;
}

/**
 * Validates external hosting provider or health-check URLs against SSRF and DNS rebinding.
 */
export async function validateSafeExternalHostingUrl(
  rawUrl: string,
  opts: {
    resolveFn?: typeof resolvePublic;
    skipDnsResolution?: boolean;
  } = {}
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = validateUrl(rawUrl);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid hosting URL.";
    const isSsrf =
      /private ip|private hostnames|localhost/i.test(msg);
    throw new HostingSecurityError(
      isSsrf ? "SSRF_BLOCKED" : "INVALID_URL",
      msg
    );
  }

  if (parsed.protocol !== "https:") {
    throw new HostingSecurityError(
      "INVALID_URL",
      "Only HTTPS URLs are permitted for external hosting targets."
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (blockedHostname(host) || (net.isIP(host) !== 0 && isPrivateIp(host))) {
    throw new HostingSecurityError(
      "SSRF_BLOCKED",
      `Blocked private or internal hosting target "${host}".`
    );
  }

  if (!opts.skipDnsResolution) {
    const resolver = opts.resolveFn ?? resolvePublic;
    try {
      await resolver(host);
    } catch (err) {
      throw new HostingSecurityError(
        "SSRF_BLOCKED",
        err instanceof Error
          ? err.message
          : `DNS resolution failed SSRF check for "${host}".`
      );
    }
  }

  return parsed;
}
