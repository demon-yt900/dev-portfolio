/**
 * Remote HTTPS MCP Client (JSON-RPC 2.0 over SSRF-Guarded HTTPS).
 *
 * - Enforces `pinnedHttpsRequest` (HTTPS only, DNS pinning, manual redirects, TLS verify).
 * - Implements `initialize`, `listTools`, and `callTool`.
 * - Redacts authentication secrets from all errors.
 */

import { randomUUID } from "node:crypto";
import { buildUntrustedToolEnvelope } from "./output-envelope";
import {
  McpTransportError,
  pinnedHttpsRequest,
  type ResolvePublicFn,
} from "./ssrf-guard";
import { validateToolList } from "./tool-schema";
import type {
  McpServerCapabilities,
  McpToolDefinition,
  McpToolOutputEnvelope,
} from "./types";

export const MCP_PROTOCOL_VERSION = "2025-03-26";

export type RemoteMcpClientOptions = {
  connectionId: string;
  userId: string;
  endpointUrl: string;
  authHeaderValue?: string;
  timeoutMs?: number;
  maxResponseBytes?: number;
  resolveFn?: ResolvePublicFn;
  fetchImpl?: typeof fetch;
};

export class RemoteHttpsMcpClient {
  private readonly opts: RemoteMcpClientOptions;

  constructor(opts: RemoteMcpClientOptions) {
    this.opts = opts;
  }

  private async rpc(method: string, params: Record<string, unknown> = {}) {
    const secrets = this.opts.authHeaderValue ? [this.opts.authHeaderValue] : [];
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (this.opts.authHeaderValue) {
      headers["Authorization"] = this.opts.authHeaderValue;
    }

    const res = await pinnedHttpsRequest({
      url: this.opts.endpointUrl,
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: randomUUID(),
        method,
        params,
      }),
      timeoutMs: this.opts.timeoutMs,
      maxResponseBytes: this.opts.maxResponseBytes,
      secretsToRedact: secrets,
      resolveFn: this.opts.resolveFn,
      fetchImpl: this.opts.fetchImpl,
    });

    if (res.status < 200 || res.status >= 300) {
      throw new McpTransportError(
        "NETWORK_ERROR",
        `MCP server returned HTTP ${res.status}.`,
        secrets
      );
    }

    let parsed: {
      jsonrpc?: string;
      result?: unknown;
      error?: { code?: number; message?: string };
    };
    try {
      parsed = JSON.parse(res.bodyText);
    } catch {
      throw new Error("Invalid JSON-RPC response from MCP server.");
    }

    if (parsed.jsonrpc !== "2.0") {
      throw new Error("Invalid MCP response: missing jsonrpc 2.0 header.");
    }
    if (parsed.error) {
      throw new McpTransportError(
        "NETWORK_ERROR",
        `MCP JSON-RPC error (${parsed.error.code ?? -1}): ${parsed.error.message || "Unknown error"}`,
        secrets
      );
    }

    return parsed.result;
  }

  async initialize(): Promise<McpServerCapabilities> {
    const result = await this.rpc("initialize", {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: {} },
      clientInfo: { name: "byo-ai-mcp-client", version: "1.0.0" },
    });

    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new Error("Invalid MCP initialize response: expected result object.");
    }

    const r = result as Record<string, unknown>;
    const protocolVersion =
      typeof r.protocolVersion === "string" ? r.protocolVersion.trim() : "";
    if (!protocolVersion) {
      throw new Error("Invalid MCP initialize response: missing protocolVersion.");
    }

    const serverInfo =
      r.serverInfo && typeof r.serverInfo === "object"
        ? (r.serverInfo as Record<string, unknown>)
        : {};
    const capabilities =
      r.capabilities && typeof r.capabilities === "object"
        ? (r.capabilities as Record<string, unknown>)
        : {};

    return {
      protocolVersion,
      serverName:
        typeof serverInfo.name === "string" ? serverInfo.name : undefined,
      serverVersion:
        typeof serverInfo.version === "string" ? serverInfo.version : undefined,
      tools:
        capabilities.tools && typeof capabilities.tools === "object"
          ? {
              listChanged: Boolean(
                (capabilities.tools as Record<string, unknown>).listChanged
              ),
            }
          : undefined,
    };
  }

  async listTools(): Promise<{
    tools: McpToolDefinition[];
    rejected: Array<{ index: number; name?: string; reason: string }>;
  }> {
    const result = await this.rpc("tools/list", {});
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new Error("Invalid MCP tools/list response.");
    }
    return validateToolList((result as Record<string, unknown>).tools);
  }

  async callTool(
    toolName: string,
    args: Record<string, unknown>,
    requestId = randomUUID()
  ): Promise<McpToolOutputEnvelope> {
    const secrets = this.opts.authHeaderValue ? [this.opts.authHeaderValue] : [];
    try {
      const result = await this.rpc("tools/call", {
        name: toolName,
        arguments: args,
      });
      return buildUntrustedToolEnvelope({
        sourceConnectionId: this.opts.connectionId,
        userId: this.opts.userId,
        toolName,
        requestId,
        rawContent: result,
        secretsToRedact: secrets,
      });
    } catch (err) {
      return buildUntrustedToolEnvelope({
        sourceConnectionId: this.opts.connectionId,
        userId: this.opts.userId,
        toolName,
        requestId,
        rawContent: null,
        secretsToRedact: secrets,
        error: {
          code: err instanceof McpTransportError ? err.code : "MCP_CALL_FAILED",
          message: err instanceof Error ? err.message : "MCP tool call failed.",
        },
      });
    }
  }
}
