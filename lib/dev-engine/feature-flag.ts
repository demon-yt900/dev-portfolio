/**
 * Feature flag gate for the DEV AI Development Engine.
 * Default is strictly disabled (false) until explicitly enabled.
 */

export function isDevEngineEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return (env.DEV_ENGINE_ENABLED || "").trim().toLowerCase() === "true";
}

export function assertDevEngineEnabled(
  env: Record<string, string | undefined> = process.env
): void {
  if (!isDevEngineEnabled(env)) {
    const err = new Error("Development Engine is disabled (DEV_ENGINE_ENABLED=false).");
    (err as Error & { statusCode?: number }).statusCode = 403;
    throw err;
  }
}
