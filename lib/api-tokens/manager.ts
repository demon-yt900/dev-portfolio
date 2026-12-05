/**
 * BYO AI API Token Manager.
 *
 * Enforces:
 * - Secure random `byo_` token generation with one-time plaintext reveal.
 * - SHA-256 hashed storage (`tokenHash`), never plaintext.
 * - Least-privilege scopes (`ai:read`, `ai:write`, `dev:read`, `dev:write`, `hosting:read`, `hosting:write`).
 * - Per-user ownership isolation, expiry, revocation, and regeneration.
 * - Per-token fixed-window rate limiting, usage analytics, and audit logs.
 */

import { randomUUID } from "node:crypto";
import { InMemoryApiTokenStore } from "./store";
import {
  generateApiToken,
  hashApiToken,
  isValidApiTokenFormat,
  redactApiTokens,
  verifyApiTokenHash,
} from "./token";
import {
  ALL_API_TOKEN_SCOPES,
  type ApiTokenAnalytics,
  type ApiTokenCreationResult,
  type ApiTokenRecord,
  type ApiTokenScope,
  type ApiTokenStore,
  type PublicApiToken,
} from "./types";

export const DEFAULT_MAX_TOKENS_PER_USER = 25;
export const DEFAULT_TOKEN_RATE_LIMIT_PER_MIN = 60;
export const MAX_TOKEN_RATE_LIMIT_PER_MIN = 300;
export const MAX_TOKEN_TTL_DAYS = 365;

export class ApiTokenError extends Error {
  readonly code:
    | "INVALID_INPUT"
    | "UNAUTHORIZED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "EXPIRED"
    | "REVOKED"
    | "RATE_LIMITED"
    | "LIMIT_EXCEEDED";
  readonly statusCode: number;
  readonly retryAfter?: number;

  constructor(
    code: ApiTokenError["code"],
    message: string,
    statusCode: number,
    retryAfter?: number
  ) {
    super(redactApiTokens(message));
    this.name = "ApiTokenError";
    this.code = code;
    this.statusCode = statusCode;
    this.retryAfter = retryAfter;
  }
}

export function toPublicApiToken(record: ApiTokenRecord): PublicApiToken {
  const { tokenHash: _hash, ...pub } = record;
  return pub;
}

export function validateTokenScopes(rawScopes: unknown): ApiTokenScope[] {
  if (!Array.isArray(rawScopes) || rawScopes.length === 0) {
    throw new ApiTokenError(
      "INVALID_INPUT",
      "At least one permission scope must be selected.",
      400
    );
  }
  const allowed = new Set<string>(ALL_API_TOKEN_SCOPES);
  const unique: ApiTokenScope[] = [];
  for (const s of rawScopes) {
    if (typeof s !== "string" || !allowed.has(s)) {
      throw new ApiTokenError(
        "INVALID_INPUT",
        `Invalid permission scope "${String(s)}".`,
        400
      );
    }
    if (!unique.includes(s as ApiTokenScope)) {
      unique.push(s as ApiTokenScope);
    }
  }
  return unique;
}

export class ApiTokenManager {
  readonly store: ApiTokenStore;
  private readonly maxTokensPerUser: number;
  private readonly rateBuckets = new Map<
    string,
    { count: number; resetAt: number }
  >();

  constructor(opts: {
    store?: ApiTokenStore;
    maxTokensPerUser?: number;
  } = {}) {
    this.store = opts.store ?? new InMemoryApiTokenStore();
    this.maxTokensPerUser =
      opts.maxTokensPerUser ?? DEFAULT_MAX_TOKENS_PER_USER;
  }

  private async requireOwnedToken(
    userId: string,
    tokenId: string
  ): Promise<ApiTokenRecord> {
    const uid = userId.trim();
    if (!uid) {
      throw new ApiTokenError("UNAUTHORIZED", "Authentication required.", 401);
    }
    const rec = await this.store.getById(tokenId);
    if (!rec) {
      throw new ApiTokenError("NOT_FOUND", "API token not found.", 404);
    }
    if (rec.userId !== uid) {
      throw new ApiTokenError(
        "FORBIDDEN",
        "Forbidden: cross-user API token access denied.",
        403
      );
    }
    return rec;
  }

  async createToken(input: {
    userId: string;
    name: string;
    description?: string;
    scopes: unknown;
    ttlDays?: number;
    rateLimitPerMin?: number;
    now?: number;
  }): Promise<ApiTokenCreationResult> {
    const userId = input.userId.trim();
    if (!userId) {
      throw new ApiTokenError("UNAUTHORIZED", "Authentication required.", 401);
    }

    const name = (input.name || "").trim().slice(0, 64);
    if (!name) {
      throw new ApiTokenError(
        "INVALID_INPUT",
        "Token name is required (1-64 characters).",
        400
      );
    }

    const existing = await this.store.listByUser(userId);
    const activeCount = existing.filter((t) => !t.revokedAt).length;
    if (activeCount >= this.maxTokensPerUser) {
      throw new ApiTokenError(
        "LIMIT_EXCEEDED",
        `Maximum active API tokens (${this.maxTokensPerUser}) reached.`,
        429
      );
    }

    const scopes = validateTokenScopes(input.scopes);
    const now = input.now ?? Date.now();

    let expiresAt: number | undefined;
    if (input.ttlDays !== undefined) {
      if (
        typeof input.ttlDays !== "number" ||
        !Number.isFinite(input.ttlDays) ||
        input.ttlDays < 1 ||
        input.ttlDays > MAX_TOKEN_TTL_DAYS
      ) {
        throw new ApiTokenError(
          "INVALID_INPUT",
          `ttlDays must be between 1 and ${MAX_TOKEN_TTL_DAYS}.`,
          400
        );
      }
      expiresAt = now + Math.floor(input.ttlDays) * 24 * 60 * 60 * 1000;
    }

    const rateLimitPerMin =
      typeof input.rateLimitPerMin === "number" &&
      Number.isFinite(input.rateLimitPerMin) &&
      input.rateLimitPerMin >= 1
        ? Math.min(Math.floor(input.rateLimitPerMin), MAX_TOKEN_RATE_LIMIT_PER_MIN)
        : DEFAULT_TOKEN_RATE_LIMIT_PER_MIN;

    const { plaintextToken, tokenHash, tokenHint } = generateApiToken();
    const record: ApiTokenRecord = {
      id: randomUUID(),
      userId,
      name,
      description: (input.description || "").trim().slice(0, 200),
      tokenHash,
      tokenHint,
      scopes,
      rateLimitPerMin,
      requestCount: 0,
      expiresAt,
      createdAt: now,
      updatedAt: now,
    };

    await this.store.save(record);
    await this.store.appendAuditEvent({
      id: randomUUID(),
      userId,
      tokenId: record.id,
      eventType: "token_created",
      details: { name: record.name, scopes: record.scopes, tokenHint },
      timestamp: now,
    });

    return {
      token: toPublicApiToken(record),
      plaintextToken,
    };
  }

  async listTokens(userId: string): Promise<PublicApiToken[]> {
    const uid = userId.trim();
    if (!uid) {
      throw new ApiTokenError("UNAUTHORIZED", "Authentication required.", 401);
    }
    const list = await this.store.listByUser(uid);
    return list.map(toPublicApiToken);
  }

  async revokeToken(
    userId: string,
    tokenId: string,
    now = Date.now()
  ): Promise<PublicApiToken> {
    const rec = await this.requireOwnedToken(userId, tokenId);
    if (!rec.revokedAt) {
      rec.revokedAt = now;
      rec.updatedAt = now;
      await this.store.save(rec);
      await this.store.appendAuditEvent({
        id: randomUUID(),
        userId: rec.userId,
        tokenId: rec.id,
        eventType: "token_revoked",
        details: { name: rec.name, tokenHint: rec.tokenHint },
        timestamp: now,
      });
    }
    return toPublicApiToken(rec);
  }

  async regenerateToken(
    userId: string,
    tokenId: string,
    now = Date.now()
  ): Promise<ApiTokenCreationResult> {
    const oldRec = await this.requireOwnedToken(userId, tokenId);
    await this.revokeToken(userId, tokenId, now);

    const remainingTtlDays = oldRec.expiresAt
      ? Math.max(1, Math.ceil((oldRec.expiresAt - now) / (24 * 60 * 60 * 1000)))
      : undefined;

    const created = await this.createToken({
      userId: oldRec.userId,
      name: oldRec.name,
      description: oldRec.description,
      scopes: oldRec.scopes,
      ttlDays: remainingTtlDays,
      rateLimitPerMin: oldRec.rateLimitPerMin,
      now,
    });

    await this.store.appendAuditEvent({
      id: randomUUID(),
      userId: oldRec.userId,
      tokenId: created.token.id,
      eventType: "token_regenerated",
      details: { replacedTokenId: oldRec.id },
      timestamp: now,
    });

    return created;
  }

  private checkTokenRateLimit(
    token: ApiTokenRecord,
    now: number
  ): { allowed: boolean; remaining: number; resetAt: number; retryAfter: number } {
    const windowMs = 60_000;
    const windowStart = Math.floor(now / windowMs) * windowMs;
    const resetAt = windowStart + windowMs;
    const key = `${token.id}:${windowStart}`;

    for (const k of this.rateBuckets.keys()) {
      const b = this.rateBuckets.get(k);
      if (b && b.resetAt <= now) {
        this.rateBuckets.delete(k);
      }
    }

    const current = this.rateBuckets.get(key) ?? { count: 0, resetAt };
    current.count += 1;
    this.rateBuckets.set(key, current);

    const remaining = Math.max(0, token.rateLimitPerMin - current.count);
    const retryAfter = Math.max(1, Math.ceil((resetAt - now) / 1000));
    return {
      allowed: current.count <= token.rateLimitPerMin,
      remaining,
      resetAt,
      retryAfter,
    };
  }

  /**
   * Authenticates an external `Authorization: Bearer byo_...` request,
   * verifies expiry/revocation, enforces `requiredScope`, and applies per-token
   * rate limiting and usage logging.
   */
  async authenticateBearerToken(opts: {
    authorizationHeader: string | null | undefined;
    requiredScope: ApiTokenScope;
    endpoint: string;
    now?: number;
  }): Promise<{
    userId: string;
    token: PublicApiToken;
    rateLimit: { limit: number; remaining: number; resetAt: number };
  }> {
    const now = opts.now ?? Date.now();
    const header = (opts.authorizationHeader || "").trim();
    const match = /^Bearer\s+(.+)$/i.exec(header);
    const rawToken = match?.[1]?.trim() || "";

    if (!isValidApiTokenFormat(rawToken)) {
      throw new ApiTokenError(
        "UNAUTHORIZED",
        "Missing or invalid BYO AI Bearer API token.",
        401
      );
    }

    const hash = hashApiToken(rawToken);
    const rec = await this.store.findByHash(hash);
    if (!rec || !verifyApiTokenHash(rawToken, rec.tokenHash)) {
      throw new ApiTokenError("UNAUTHORIZED", "Invalid API token.", 401);
    }

    if (rec.revokedAt) {
      await this.store.appendUsageLog({
        id: randomUUID(),
        tokenId: rec.id,
        userId: rec.userId,
        endpoint: opts.endpoint,
        scopeUsed: opts.requiredScope,
        statusCode: 401,
        errorCode: "REVOKED",
        timestamp: now,
      });
      throw new ApiTokenError("REVOKED", "API token has been revoked.", 401);
    }

    if (rec.expiresAt !== undefined && now >= rec.expiresAt) {
      await this.store.appendUsageLog({
        id: randomUUID(),
        tokenId: rec.id,
        userId: rec.userId,
        endpoint: opts.endpoint,
        scopeUsed: opts.requiredScope,
        statusCode: 401,
        errorCode: "EXPIRED",
        timestamp: now,
      });
      throw new ApiTokenError("EXPIRED", "API token has expired.", 401);
    }

    if (!rec.scopes.includes(opts.requiredScope)) {
      await this.store.appendAuditEvent({
        id: randomUUID(),
        userId: rec.userId,
        tokenId: rec.id,
        eventType: "token_scope_denied",
        details: {
          requiredScope: opts.requiredScope,
          endpoint: opts.endpoint,
        },
        timestamp: now,
      });
      await this.store.appendUsageLog({
        id: randomUUID(),
        tokenId: rec.id,
        userId: rec.userId,
        endpoint: opts.endpoint,
        scopeUsed: opts.requiredScope,
        statusCode: 403,
        errorCode: "INSUFFICIENT_SCOPE",
        timestamp: now,
      });
      throw new ApiTokenError(
        "FORBIDDEN",
        `API token lacks required scope "${opts.requiredScope}".`,
        403
      );
    }

    const rl = this.checkTokenRateLimit(rec, now);
    if (!rl.allowed) {
      await this.store.appendAuditEvent({
        id: randomUUID(),
        userId: rec.userId,
        tokenId: rec.id,
        eventType: "token_rate_limited",
        details: { endpoint: opts.endpoint, limit: rec.rateLimitPerMin },
        timestamp: now,
      });
      await this.store.appendUsageLog({
        id: randomUUID(),
        tokenId: rec.id,
        userId: rec.userId,
        endpoint: opts.endpoint,
        scopeUsed: opts.requiredScope,
        statusCode: 429,
        errorCode: "RATE_LIMITED",
        timestamp: now,
      });
      throw new ApiTokenError(
        "RATE_LIMITED",
        `Token rate limit (${rec.rateLimitPerMin}/min) exceeded.`,
        429,
        rl.retryAfter
      );
    }

    rec.requestCount += 1;
    rec.lastUsedAt = now;
    rec.updatedAt = now;
    await this.store.save(rec);
    await this.store.appendUsageLog({
      id: randomUUID(),
      tokenId: rec.id,
      userId: rec.userId,
      endpoint: opts.endpoint,
      scopeUsed: opts.requiredScope,
      statusCode: 200,
      timestamp: now,
    });

    return {
      userId: rec.userId,
      token: toPublicApiToken(rec),
      rateLimit: {
        limit: rec.rateLimitPerMin,
        remaining: rl.remaining,
        resetAt: rl.resetAt,
      },
    };
  }

  async getAnalytics(userId: string): Promise<ApiTokenAnalytics> {
    const uid = userId.trim();
    if (!uid) {
      throw new ApiTokenError("UNAUTHORIZED", "Authentication required.", 401);
    }
    const tokens = await this.store.listByUser(uid);
    const now = Date.now();
    const activeTokens = tokens.filter(
      (t) => !t.revokedAt && (t.expiresAt === undefined || t.expiresAt > now)
    ).length;
    const totalRequests = tokens.reduce((acc, t) => acc + t.requestCount, 0);

    return {
      totalTokens: tokens.length,
      activeTokens,
      totalRequests,
      recentLogs: await this.store.listUsageLogsByUser(uid, 25),
      recentAuditEvents: await this.store.listAuditEventsByUser(uid, 25),
    };
  }
}
