/**
 * MCP Connection Manager — Unified Control-Plane Orchestrator (Phase 3).
 *
 * Enforces:
 * - `DEV_ENGINE_ENABLED=true` feature flag gate on every operation.
 * - Strict server-side `userId` ownership on all connections, pairings, tools & logs.
 * - Remote HTTPS MCP discovery via `RemoteHttpsMcpClient` + `pinnedHttpsRequest`.
 * - Local Outbound WSS pairing via `InMemoryMcpPairingStore` (or custom store).
 * - Tool registry cleanup on disconnect.
 * - Redacted audit events.
 */

import { randomUUID } from "node:crypto";
import { assertDevEngineEnabled } from "../feature-flag";
import { redactDevSecrets } from "../vault";
import { RemoteHttpsMcpClient } from "./client";
import {
  createPairingToken,
  InMemoryMcpPairingStore,
  redeemPairingToken,
  type McpPairingStore,
} from "./pairing";
import { validateHttpsMcpUrl, type ResolvePublicFn } from "./ssrf-guard";
import { McpToolRegistry } from "./tool-registry";
import type {
  McpAuditEvent,
  McpConnectionRecord,
  McpPermissionScope,
  McpRegisteredTool,
  McpRelaySession,
  McpTransport,
} from "./types";

export class McpConnectionManager {
  private readonly connections = new Map<string, McpConnectionRecord>();
  private readonly authHeaders = new Map<string, string>();
  private readonly auditLog: McpAuditEvent[] = [];
  readonly toolRegistry: McpToolRegistry;
  readonly pairingStore: McpPairingStore;
  private readonly env: Record<string, string | undefined>;
  private readonly resolveFn?: ResolvePublicFn;
  private readonly fetchImpl?: typeof fetch;

  constructor(opts: {
    toolRegistry?: McpToolRegistry;
    pairingStore?: McpPairingStore;
    env?: Record<string, string | undefined>;
    resolveFn?: ResolvePublicFn;
    fetchImpl?: typeof fetch;
  } = {}) {
    this.toolRegistry = opts.toolRegistry || new McpToolRegistry();
    this.pairingStore = opts.pairingStore || new InMemoryMcpPairingStore();
    this.env = opts.env || process.env;
    this.resolveFn = opts.resolveFn;
    this.fetchImpl = opts.fetchImpl;
  }

  private assertEnabled(): void {
    assertDevEngineEnabled(this.env);
  }

  private requireOwnedConnection(
    userId: string,
    connectionId: string
  ): McpConnectionRecord {
    const conn = this.connections.get(connectionId);
    if (!conn) {
      throw new Error("MCP connection not found.");
    }
    if (conn.userId !== userId.trim()) {
      throw new Error("Forbidden: cross-user MCP connection access denied.");
    }
    return conn;
  }

  private recordAudit(event: McpAuditEvent): void {
    this.auditLog.push(event);
  }

  createConnection(input: {
    userId: string;
    name: string;
    transport: McpTransport;
    endpointUrl?: string;
    authHeaderValue?: string;
    now?: number;
  }): McpConnectionRecord {
    this.assertEnabled();
    const userId = input.userId.trim();
    if (!userId) throw new Error("Authenticated userId is required.");

    const now = input.now ?? Date.now();
    let normalizedUrl: string | undefined;

    if (input.transport === "https_remote") {
      if (!input.endpointUrl) {
        throw new Error("endpointUrl is required for https_remote MCP.");
      }
      normalizedUrl = validateHttpsMcpUrl(input.endpointUrl).toString();
    }

    const id = randomUUID();
    const record: McpConnectionRecord = {
      id,
      userId,
      name: input.name.trim().slice(0, 64) || "MCP Server",
      transport: input.transport,
      endpointUrl: normalizedUrl,
      status: input.transport === "local_wss" ? "pending_pairing" : "disconnected",
      createdAt: now,
      updatedAt: now,
    };

    this.connections.set(id, record);
    if (input.authHeaderValue) {
      this.authHeaders.set(id, input.authHeaderValue);
    }

    this.recordAudit({
      eventType: "mcp_connection_created",
      userId,
      connectionId: id,
      timestamp: now,
      details: { transport: input.transport, name: record.name },
    });

    return { ...record };
  }

  listUserConnections(userId: string): McpConnectionRecord[] {
    this.assertEnabled();
    const uid = userId.trim();
    return [...this.connections.values()]
      .filter((c) => c.userId === uid)
      .map((c) => ({ ...c }));
  }

  async connectAndDiscoverRemote(
    userId: string,
    connectionId: string,
    grantedScopes: Set<McpPermissionScope> = new Set(["discover", "execute"])
  ): Promise<{
    connection: McpConnectionRecord;
    tools: McpRegisteredTool[];
    rejectedTools: Array<{ index: number; name?: string; reason: string }>;
  }> {
    this.assertEnabled();
    if (!grantedScopes.has("discover")) {
      throw new Error("Forbidden: MCP discovery scope not granted.");
    }

    const conn = this.requireOwnedConnection(userId, connectionId);
    if (conn.transport !== "https_remote" || !conn.endpointUrl) {
      throw new Error("Connection is not a remote HTTPS MCP server.");
    }

    const authHeader = this.authHeaders.get(connectionId);
    const client = new RemoteHttpsMcpClient({
      connectionId,
      userId: conn.userId,
      endpointUrl: conn.endpointUrl,
      authHeaderValue: authHeader,
      resolveFn: this.resolveFn,
      fetchImpl: this.fetchImpl,
    });

    try {
      const capabilities = await client.initialize();
      const { tools, rejected } = await client.listTools();
      const { registered } = this.toolRegistry.registerDiscoveredTools({
        userId: conn.userId,
        connectionId,
        tools,
      });

      const now = Date.now();
      conn.status = "connected";
      conn.capabilities = capabilities;
      conn.lastError = undefined;
      conn.lastHealthAt = now;
      conn.updatedAt = now;

      this.recordAudit({
        eventType: "mcp_tools_discovered",
        userId: conn.userId,
        connectionId,
        timestamp: now,
        details: { discoveredCount: registered.length, rejectedCount: rejected.length },
      });

      return { connection: { ...conn }, tools: registered, rejectedTools: rejected };
    } catch (err) {
      const secrets = authHeader ? [authHeader] : [];
      conn.status = "error";
      conn.lastError = redactDevSecrets(
        err instanceof Error ? err.message : "MCP discovery failed.",
        secrets
      );
      conn.updatedAt = Date.now();
      throw err;
    }
  }

  async createLocalPairing(
    userId: string,
    connectionId: string,
    ttlMs?: number
  ): Promise<{ pairingToken: string; expiresAt: number }> {
    this.assertEnabled();
    const conn = this.requireOwnedConnection(userId, connectionId);
    if (conn.transport !== "local_wss") {
      throw new Error("Pairing is only supported for local_wss MCP connections.");
    }

    const result = await createPairingToken({
      userId: conn.userId,
      connectionId,
      store: this.pairingStore,
      ttlMs,
    });

    this.recordAudit({
      eventType: "mcp_pairing_created",
      userId: conn.userId,
      connectionId,
      timestamp: Date.now(),
      details: { expiresAt: result.expiresAt },
    });

    return result;
  }

  async redeemLocalPairing(
    userId: string,
    connectionId: string,
    token: string
  ): Promise<{ session: McpRelaySession; sessionSecret: string }> {
    this.assertEnabled();
    const conn = this.requireOwnedConnection(userId, connectionId);
    const redeemed = await redeemPairingToken({
      token,
      requestingUserId: conn.userId,
      connectionId,
      store: this.pairingStore,
    });

    const now = Date.now();
    conn.status = "connected";
    conn.lastHealthAt = now;
    conn.updatedAt = now;

    this.recordAudit({
      eventType: "mcp_pairing_redeemed",
      userId: conn.userId,
      connectionId,
      timestamp: now,
      details: { sessionId: redeemed.session.sessionId },
    });

    return redeemed;
  }

  disconnect(userId: string, connectionId: string): McpConnectionRecord {
    this.assertEnabled();
    const conn = this.requireOwnedConnection(userId, connectionId);
    this.toolRegistry.clearConnectionTools(conn.userId, connectionId);
    conn.status = "disconnected";
    conn.updatedAt = Date.now();

    this.recordAudit({
      eventType: "mcp_connection_disconnected",
      userId: conn.userId,
      connectionId,
      timestamp: conn.updatedAt,
      details: {},
    });

    return { ...conn };
  }

  deleteConnection(userId: string, connectionId: string): void {
    this.assertEnabled();
    const conn = this.requireOwnedConnection(userId, connectionId);
    this.toolRegistry.clearConnectionTools(conn.userId, connectionId);
    this.connections.delete(connectionId);
    this.authHeaders.delete(connectionId);

    this.recordAudit({
      eventType: "mcp_connection_deleted",
      userId: conn.userId,
      connectionId,
      timestamp: Date.now(),
      details: {},
    });
  }

  getAuditEvents(userId: string): McpAuditEvent[] {
    this.assertEnabled();
    const uid = userId.trim();
    return this.auditLog.filter((e) => e.userId === uid);
  }
}
