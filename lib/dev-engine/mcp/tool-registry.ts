/**
 * Per-User, Per-Connection MCP Tool Registry.
 *
 * - Binds every discovered tool to (userId, connectionId).
 * - Handles duplicate/conflicting tool names deterministically.
 * - Clears tools immediately on disconnect so registry never becomes stale.
 * - Separates `discover` vs `execute` permission checks.
 */

import type {
  McpPermissionScope,
  McpRegisteredTool,
  McpToolDefinition,
} from "./types";

export class McpToolRegistry {
  // Keyed by `${userId}::${connectionId}`
  private readonly byConnection = new Map<string, McpRegisteredTool[]>();

  private connKey(userId: string, connectionId: string): string {
    return `${userId.trim()}::${connectionId.trim()}`;
  }

  registerDiscoveredTools(opts: {
    userId: string;
    connectionId: string;
    tools: McpToolDefinition[];
    defaultScope?: McpPermissionScope;
    now?: number;
  }): {
    registered: McpRegisteredTool[];
    duplicatesRenamed: string[];
  } {
    const userId = opts.userId.trim();
    const connectionId = opts.connectionId.trim();
    const now = opts.now ?? Date.now();
    const scope = opts.defaultScope ?? "execute";

    const seenInConn = new Set<string>();
    const duplicatesRenamed: string[] = [];
    const registered: McpRegisteredTool[] = [];

    for (const tool of opts.tools) {
      let effectiveToolName = tool.name;
      if (seenInConn.has(effectiveToolName)) {
        let suffix = 2;
        while (seenInConn.has(`${tool.name}__dup${suffix}`)) suffix += 1;
        effectiveToolName = `${tool.name}__dup${suffix}`;
        duplicatesRenamed.push(`${tool.name} -> ${effectiveToolName}`);
      }
      seenInConn.add(effectiveToolName);

      registered.push({
        qualifiedName: `mcp:${connectionId}:${effectiveToolName}`,
        toolName: effectiveToolName,
        description: tool.description,
        inputSchema: tool.inputSchema,
        userId,
        connectionId,
        requiredScope: scope,
        discoveredAt: now,
      });
    }

    this.byConnection.set(this.connKey(userId, connectionId), registered);
    return { registered, duplicatesRenamed };
  }

  listUserTools(userId: string): McpRegisteredTool[] {
    const prefix = `${userId.trim()}::`;
    const out: McpRegisteredTool[] = [];
    for (const [key, list] of this.byConnection.entries()) {
      if (key.startsWith(prefix)) {
        out.push(...list);
      }
    }
    return out;
  }

  listConnectionTools(
    userId: string,
    connectionId: string
  ): McpRegisteredTool[] {
    return [
      ...(this.byConnection.get(this.connKey(userId, connectionId)) || []),
    ];
  }

  getToolForExecution(opts: {
    userId: string;
    connectionId: string;
    toolName: string;
    grantedScopes: Set<McpPermissionScope>;
  }): McpRegisteredTool {
    if (!opts.grantedScopes.has("execute")) {
      throw new Error("Forbidden: MCP tool execution scope not granted.");
    }
    const list = this.listConnectionTools(opts.userId, opts.connectionId);
    const found = list.find(
      (t) =>
        t.toolName === opts.toolName || t.qualifiedName === opts.toolName
    );
    if (!found) {
      throw new Error(
        `MCP tool "${opts.toolName}" not found for this user connection.`
      );
    }
    if (found.userId !== opts.userId.trim()) {
      throw new Error("Forbidden: cross-user MCP tool access denied.");
    }
    return found;
  }

  clearConnectionTools(userId: string, connectionId: string): void {
    this.byConnection.delete(this.connKey(userId, connectionId));
  }
}
