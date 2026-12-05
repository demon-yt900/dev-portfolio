/**
 * Phase 3: BYO AI MCP Connection Manager — Core Types
 *
 * MCP is strictly a tool & context connectivity protocol, never an AI model
 * or API authentication replacement. All tool outputs are untrusted data.
 */

export type McpTransport = "https_remote" | "local_wss";

export type McpConnectionStatus =
  | "pending_pairing"
  | "connected"
  | "disconnected"
  | "error";

export type McpPermissionScope = "discover" | "execute";

export type McpServerCapabilities = {
  protocolVersion: string;
  serverName?: string;
  serverVersion?: string;
  tools?: { listChanged?: boolean };
};

export type McpToolJsonSchema = {
  type: "object";
  properties?: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean | Record<string, unknown>;
};

export type McpToolDefinition = {
  name: string;
  description: string;
  inputSchema: McpToolJsonSchema;
};

export type McpRegisteredTool = {
  qualifiedName: string;
  toolName: string;
  description: string;
  inputSchema: McpToolJsonSchema;
  userId: string;
  connectionId: string;
  requiredScope: McpPermissionScope;
  discoveredAt: number;
};

export type McpConnectionRecord = {
  id: string;
  userId: string;
  name: string;
  transport: McpTransport;
  endpointUrl?: string;
  encryptedAuthToken?: string;
  status: McpConnectionStatus;
  capabilities?: McpServerCapabilities;
  lastError?: string;
  lastHealthAt?: number;
  createdAt: number;
  updatedAt: number;
};

export type McpToolOutputValidationStatus =
  | "valid"
  | "malformed"
  | "truncated"
  | "error";

export type McpToolOutputEnvelope = {
  trustLevel: "untrusted_data";
  sourceConnectionId: string;
  userId: string;
  toolName: string;
  requestId: string;
  content: unknown;
  contentType: "json" | "text" | "error";
  timestamp: string;
  validationStatus: McpToolOutputValidationStatus;
  truncated: boolean;
  originalBytes: number;
  error?: {
    code: string;
    message: string;
  };
};

export type McpAuditEvent = {
  eventType:
    | "mcp_connection_created"
    | "mcp_pairing_created"
    | "mcp_pairing_redeemed"
    | "mcp_tools_discovered"
    | "mcp_connection_disconnected"
    | "mcp_connection_deleted";
  userId: string;
  connectionId: string;
  timestamp: number;
  details: Record<string, unknown>;
};

export type McpPairingRecord = {
  tokenHash: string;
  userId: string;
  connectionId: string;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
};

export type McpRelaySession = {
  sessionId: string;
  sessionSecretHash: string;
  userId: string;
  connectionId: string;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
};

export type McpRelayMessageType =
  | "pair_hello"
  | "auth_session"
  | "mcp_request"
  | "mcp_response"
  | "ping"
  | "pong"
  | "error";

export type McpRelayMessage = {
  messageId: string;
  type: McpRelayMessageType;
  sessionId: string;
  connectionId: string;
  timestamp: number;
  payload?: Record<string, unknown>;
};
