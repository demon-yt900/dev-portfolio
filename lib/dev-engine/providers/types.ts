import { redactDevSecrets, type DevProviderId } from "../vault";

export type DevProviderCapabilities = {
  provider: DevProviderId;
  displayName: string;
  supportsStreaming: boolean;
  supportsToolCalling: boolean;
  supportsParallelToolCalls: boolean;
  supportsStrictJsonSchema: boolean;
  supportsReasoningStream: boolean;
  systemPromptPlacement: "system_message" | "top_level_field";
  defaultModel: string;
  models: string[];
};

export type DevToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  strict?: boolean;
};

export type DevToolCall = {
  id: string;
  name: string;
  argumentsJson: string;
};

export type DevMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: DevToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export type DevStreamEvent =
  | { type: "delta"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "tool_call"; call: DevToolCall }
  | { type: "usage"; inputTokens: number; outputTokens: number }
  | { type: "done"; finishReason?: string };

export type DevTurnRequest = {
  apiKey: string;
  model: string;
  messages: DevMessage[];
  tools?: DevToolDefinition[];
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
};

export type DevProviderErrorCode =
  | "AUTH_INVALID"
  | "RATE_LIMIT_OR_QUOTA"
  | "BAD_REQUEST"
  | "TIMEOUT"
  | "CANCELLED"
  | "PROVIDER_UNAVAILABLE";

export class DevProviderError extends Error {
  readonly code: DevProviderErrorCode;
  readonly provider: DevProviderId;
  readonly status?: number;
  readonly retryable: boolean;

  constructor(opts: {
    message: string;
    code: DevProviderErrorCode;
    provider: DevProviderId;
    status?: number;
    retryable: boolean;
    secretsToRedact?: string[];
  }) {
    super(redactDevSecrets(opts.message, opts.secretsToRedact || []));
    this.name = "DevProviderError";
    this.code = opts.code;
    this.provider = opts.provider;
    this.status = opts.status;
    this.retryable = opts.retryable;
  }
}

export interface DevProviderAdapter {
  readonly capabilities: DevProviderCapabilities;
  buildRequestBody(req: DevTurnRequest): Record<string, unknown>;
  streamTurn(req: DevTurnRequest): AsyncGenerator<DevStreamEvent>;
}

export function classifyHttpStatus(status: number): {
  code: DevProviderErrorCode;
  retryable: boolean;
} {
  if (status === 401 || status === 403) {
    return { code: "AUTH_INVALID", retryable: false };
  }
  if (status === 429) {
    return { code: "RATE_LIMIT_OR_QUOTA", retryable: false };
  }
  if (status >= 400 && status < 500) {
    return { code: "BAD_REQUEST", retryable: false };
  }
  return { code: "PROVIDER_UNAVAILABLE", retryable: true };
}

export function createCombinedSignal(
  externalSignal?: AbortSignal,
  timeoutMs = 30_000
): { signal: AbortSignal; cleanup: () => void; wasTimedOut: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error("Provider request timed out"));
  }, timeoutMs);

  return {
    signal: controller.signal,
    wasTimedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

export async function* parseSseStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<{ event?: string; data: string }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let currentEvent: string | undefined;

  try {
    while (true) {
      if (signal?.aborted) break;
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const rawLine of lines) {
        const line = rawLine.replace(/\r$/, "");
        if (!line) {
          currentEvent = undefined;
          continue;
        }
        if (line.startsWith("event:")) {
          currentEvent = line.slice(6).trim();
          continue;
        }
        if (line.startsWith("data:")) {
          yield { event: currentEvent, data: line.slice(5).trim() };
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export function mapProviderFailure(
  err: unknown,
  provider: DevProviderId,
  apiKey: string,
  timedOut: boolean
): DevProviderError {
  if (err instanceof DevProviderError) return err;
  if (timedOut) {
    return new DevProviderError({
      message: `${provider} request timed out.`,
      code: "TIMEOUT",
      provider,
      retryable: true,
      secretsToRedact: [apiKey],
    });
  }
  if (err instanceof DOMException && err.name === "AbortError") {
    return new DevProviderError({
      message: `${provider} request cancelled.`,
      code: "CANCELLED",
      provider,
      retryable: false,
      secretsToRedact: [apiKey],
    });
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.toLowerCase().includes("abort")) {
    return new DevProviderError({
      message: `${provider} request cancelled.`,
      code: "CANCELLED",
      provider,
      retryable: false,
      secretsToRedact: [apiKey],
    });
  }
  return new DevProviderError({
    message: msg || `${provider} request failed.`,
    code: "PROVIDER_UNAVAILABLE",
    provider,
    retryable: true,
    secretsToRedact: [apiKey],
  });
}
