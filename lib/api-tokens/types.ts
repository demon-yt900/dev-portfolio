/**
 * BYO AI API Token & Developer Platform — Core Types
 *
 * Strictly separated from Google OAuth cookie authentication (`lib/auth.ts`)
 * and the Conversation Engine (`/api/ai`).
 */

export type ApiTokenScope =
  | "ai:read"
  | "ai:write"
  | "dev:read"
  | "dev:write"
  | "hosting:read"
  | "hosting:write";

export const ALL_API_TOKEN_SCOPES: ApiTokenScope[] = [
  "ai:read",
  "ai:write",
  "dev:read",
  "dev:write",
  "hosting:read",
  "hosting:write",
];

export type ApiTokenRecord = {
  id: string;
  userId: string;
  name: string;
  description: string;
  tokenHash: string; // SHA-256 hex digest; plaintext is NEVER persisted
  tokenHint: string; // e.g. "byo_abcd...wxyz"
  scopes: ApiTokenScope[];
  rateLimitPerMin: number;
  requestCount: number;
  lastUsedAt?: number;
  expiresAt?: number;
  revokedAt?: number;
  createdAt: number;
  updatedAt: number;
};

/** Safe projection returned to APIs and UI (never includes tokenHash or plaintext). */
export type PublicApiToken = Omit<ApiTokenRecord, "tokenHash">;

export type ApiTokenCreationResult = {
  token: PublicApiToken;
  /** Displayed ONCE at creation/regeneration; never stored or retrievable again. */
  plaintextToken: string;
};

export type ApiTokenUsageLog = {
  id: string;
  tokenId: string;
  userId: string;
  endpoint: string;
  scopeUsed: ApiTokenScope;
  statusCode: number;
  errorCode?: string;
  timestamp: number;
};

export type ApiTokenAuditEvent = {
  id: string;
  userId: string;
  tokenId: string;
  eventType:
    | "token_created"
    | "token_revoked"
    | "token_regenerated"
    | "token_auth_failed"
    | "token_scope_denied"
    | "token_rate_limited";
  details: Record<string, unknown>;
  timestamp: number;
};

export type ApiTokenAnalytics = {
  totalTokens: number;
  activeTokens: number;
  totalRequests: number;
  recentLogs: ApiTokenUsageLog[];
  recentAuditEvents: ApiTokenAuditEvent[];
};

export interface ApiTokenStore {
  save(record: ApiTokenRecord): Promise<void>;
  getById(tokenId: string): Promise<ApiTokenRecord | null>;
  findByHash(tokenHash: string): Promise<ApiTokenRecord | null>;
  listByUser(userId: string): Promise<ApiTokenRecord[]>;
  appendUsageLog(log: ApiTokenUsageLog): Promise<void>;
  listUsageLogsByUser(userId: string, limit?: number): Promise<ApiTokenUsageLog[]>;
  appendAuditEvent(event: ApiTokenAuditEvent): Promise<void>;
  listAuditEventsByUser(
    userId: string,
    limit?: number
  ): Promise<ApiTokenAuditEvent[]>;
}
