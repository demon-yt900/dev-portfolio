/**
 * Feature flag gate for the BYO AI Universal Hosting & Deployment Engine.
 * Default is strictly disabled (false) until explicitly enabled.
 */

export function isHostingEngineEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return (env.HOSTING_ENGINE_ENABLED || "").trim().toLowerCase() === "true";
}

export function assertHostingEngineEnabled(
  env: Record<string, string | undefined> = process.env
): void {
  if (!isHostingEngineEnabled(env)) {
    const err = new Error(
      "BYO AI Hosting Engine is disabled (HOSTING_ENGINE_ENABLED=false)."
    );
    (err as Error & { statusCode?: number }).statusCode = 403;
    throw err;
  }
}
