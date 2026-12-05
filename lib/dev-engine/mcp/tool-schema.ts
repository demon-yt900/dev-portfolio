/**
 * MCP Tool Schema & Metadata Validator.
 *
 * Enforces strict structural limits and treats all descriptions strictly as
 * untrusted metadata (never as system/developer instructions).
 */

import type { McpToolDefinition, McpToolJsonSchema } from "./types";

export const MAX_TOOLS_PER_SERVER = 128;
export const MAX_TOOL_SCHEMA_BYTES = 32 * 1024; // 32 KB
export const MAX_TOOL_DESCRIPTION_CHARS = 1024;
const TOOL_NAME_REGEX = /^[a-zA-Z0-9_.-]{1,64}$/;

export function sanitizeUntrustedDescription(raw: unknown): string {
  if (typeof raw !== "string") return "";
  // Strip ASCII control characters (except spaces) and cap length
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TOOL_DESCRIPTION_CHARS);
}

export function validateToolSchema(raw: unknown): {
  valid: boolean;
  tool?: McpToolDefinition;
  reason?: string;
} {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, reason: "Tool entry must be an object." };
  }

  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  if (!TOOL_NAME_REGEX.test(name)) {
    return {
      valid: false,
      reason: "Invalid tool name (must match ^[a-zA-Z0-9_.-]{1,64}$).",
    };
  }

  const schema = obj.inputSchema;
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    return { valid: false, reason: `Tool "${name}" missing inputSchema object.` };
  }

  const schemaObj = schema as Record<string, unknown>;
  if (schemaObj.type !== "object") {
    return {
      valid: false,
      reason: `Tool "${name}" inputSchema.type must be "object".`,
    };
  }

  if (
    schemaObj.properties !== undefined &&
    (typeof schemaObj.properties !== "object" ||
      schemaObj.properties === null ||
      Array.isArray(schemaObj.properties))
  ) {
    return {
      valid: false,
      reason: `Tool "${name}" inputSchema.properties must be an object.`,
    };
  }

  if (
    schemaObj.required !== undefined &&
    (!Array.isArray(schemaObj.required) ||
      !schemaObj.required.every((item) => typeof item === "string"))
  ) {
    return {
      valid: false,
      reason: `Tool "${name}" inputSchema.required must be an array of strings.`,
    };
  }

  const serializedBytes = Buffer.byteLength(JSON.stringify(schemaObj), "utf8");
  if (serializedBytes > MAX_TOOL_SCHEMA_BYTES) {
    return {
      valid: false,
      reason: `Tool "${name}" schema exceeds ${MAX_TOOL_SCHEMA_BYTES} bytes.`,
    };
  }

  return {
    valid: true,
    tool: {
      name,
      description: sanitizeUntrustedDescription(obj.description),
      inputSchema: schemaObj as McpToolJsonSchema,
    },
  };
}

export function validateToolList(rawTools: unknown): {
  tools: McpToolDefinition[];
  rejected: Array<{ index: number; name?: string; reason: string }>;
} {
  if (!Array.isArray(rawTools)) {
    throw new Error("MCP tools/list result must contain a tools array.");
  }
  if (rawTools.length > MAX_TOOLS_PER_SERVER) {
    throw new Error(
      `MCP server returned ${rawTools.length} tools, exceeding limit of ${MAX_TOOLS_PER_SERVER}.`
    );
  }

  const tools: McpToolDefinition[] = [];
  const rejected: Array<{ index: number; name?: string; reason: string }> = [];

  for (let i = 0; i < rawTools.length; i += 1) {
    const res = validateToolSchema(rawTools[i]);
    if (res.valid && res.tool) {
      tools.push(res.tool);
    } else {
      const maybeName =
        rawTools[i] && typeof rawTools[i] === "object"
          ? String((rawTools[i] as Record<string, unknown>).name || "")
          : undefined;
      rejected.push({
        index: i,
        name: maybeName || undefined,
        reason: res.reason || "Invalid tool schema.",
      });
    }
  }

  return { tools, rejected };
}
