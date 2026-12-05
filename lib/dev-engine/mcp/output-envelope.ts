/**
 * Untrusted Tool-Output Security Envelope.
 *
 * Security rules:
 * - Every MCP tool output is strictly `trustLevel: "untrusted_data"`.
 * - Secrets are redacted via `redactDevSecrets`.
 * - Oversized payloads are safely truncated with `truncated: true`.
 * - Malformed JSON / invalid payloads are handled without throwing.
 * - Prompt-injection payloads remain escaped inside data delimiters when
 *   formatted for an AI model, never elevated to system instructions.
 */

import { redactDevSecrets } from "../vault";
import type { McpToolOutputEnvelope } from "./types";

export const DEFAULT_MAX_TOOL_OUTPUT_BYTES = 64 * 1024; // 64 KB

function truncateUtf8(text: string, maxBytes: number): { text: string; truncated: boolean } {
  const buf = Buffer.from(text, "utf8");
  if (buf.byteLength <= maxBytes) {
    return { text, truncated: false };
  }
  const sliced = buf.subarray(0, maxBytes).toString("utf8");
  return { text: `${sliced}\n...[TRUNCATED]`, truncated: true };
}

export function buildUntrustedToolEnvelope(input: {
  sourceConnectionId: string;
  userId: string;
  toolName: string;
  requestId: string;
  rawContent: unknown;
  maxBytes?: number;
  secretsToRedact?: string[];
  error?: { code: string; message: string };
  timestamp?: string;
}): McpToolOutputEnvelope {
  const maxBytes = input.maxBytes ?? DEFAULT_MAX_TOOL_OUTPUT_BYTES;
  const secrets = input.secretsToRedact || [];
  const timestamp = input.timestamp || new Date().toISOString();

  if (input.error) {
    const safeMsg = redactDevSecrets(input.error.message, secrets);
    return {
      trustLevel: "untrusted_data",
      sourceConnectionId: input.sourceConnectionId,
      userId: input.userId,
      toolName: input.toolName,
      requestId: input.requestId,
      content: null,
      contentType: "error",
      timestamp,
      validationStatus: "error",
      truncated: false,
      originalBytes: Buffer.byteLength(safeMsg, "utf8"),
      error: {
        code: input.error.code,
        message: safeMsg,
      },
    };
  }

  let serialized: string;
  let contentType: "json" | "text" = "text";
  let validationStatus: McpToolOutputEnvelope["validationStatus"] = "valid";
  let normalizedContent: unknown = input.rawContent;

  if (typeof input.rawContent === "string") {
    const redacted = redactDevSecrets(input.rawContent, secrets);
    serialized = redacted;
    const trimmed = redacted.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        normalizedContent = JSON.parse(trimmed);
        contentType = "json";
      } catch {
        // Invalid JSON string returned where structured JSON was expected
        validationStatus = "malformed";
        contentType = "text";
        normalizedContent = redacted;
      }
    } else {
      normalizedContent = redacted;
    }
  } else if (input.rawContent && typeof input.rawContent === "object") {
    try {
      const rawJson = JSON.stringify(input.rawContent);
      const redactedJson = redactDevSecrets(rawJson, secrets);
      serialized = redactedJson;
      normalizedContent = JSON.parse(redactedJson);
      contentType = "json";
    } catch {
      validationStatus = "malformed";
      serialized = "[UNSERIALIZABLE_TOOL_PAYLOAD]";
      normalizedContent = serialized;
    }
  } else {
    serialized = redactDevSecrets(String(input.rawContent ?? ""), secrets);
    normalizedContent = serialized;
  }

  const originalBytes = Buffer.byteLength(serialized, "utf8");
  const { text: boundedText, truncated } = truncateUtf8(serialized, maxBytes);

  if (truncated) {
    validationStatus = "truncated";
    normalizedContent = boundedText;
    contentType = "text";
  }

  return {
    trustLevel: "untrusted_data",
    sourceConnectionId: input.sourceConnectionId,
    userId: input.userId,
    toolName: input.toolName,
    requestId: input.requestId,
    content: normalizedContent,
    contentType,
    timestamp,
    validationStatus,
    truncated,
    originalBytes,
  };
}

/**
 * Formats an untrusted MCP envelope as escaped data for model consumption.
 * Escapes angle brackets inside the payload so injected closing tags cannot
 * break out of the untrusted data boundary.
 */
export function formatUntrustedToolResultForModel(
  envelope: McpToolOutputEnvelope
): string {
  const raw =
    typeof envelope.content === "string"
      ? envelope.content
      : JSON.stringify(envelope.content);
  const escaped = (raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  return [
    `<untrusted_mcp_output trust="${envelope.trustLevel}" connection="${envelope.sourceConnectionId}" tool="${envelope.toolName}" status="${envelope.validationStatus}">`,
    escaped,
    `</untrusted_mcp_output>`,
  ].join("\n");
}
