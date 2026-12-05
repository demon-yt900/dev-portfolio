/**
 * Singleton runtime for BYO AI API Token Manager (In-Memory Local Store).
 * Production deployments will back `ApiTokenStore` with Neon PostgreSQL.
 */

import { ApiTokenManager } from "./manager";

let cachedTokenManager: ApiTokenManager | null = null;

export function getApiTokenManager(): ApiTokenManager {
  if (!cachedTokenManager) {
    cachedTokenManager = new ApiTokenManager();
  }
  return cachedTokenManager;
}
