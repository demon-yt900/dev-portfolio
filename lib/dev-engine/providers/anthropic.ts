import {
  classifyHttpStatus,
  createCombinedSignal,
  DevProviderError,
  mapProviderFailure,
  parseSseStream,
  type DevMessage,
  type DevProviderAdapter,
  type DevProviderCapabilities,
  type DevStreamEvent,
  type DevTurnRequest,
} from "./types";

const CAPABILITIES: DevProviderCapabilities = {
  provider: "anthropic",
  displayName: "Anthropic Claude",
  supportsStreaming: true,
  supportsToolCalling: true,
  supportsParallelToolCalls: true,
  supportsStrictJsonSchema: false,
  supportsReasoningStream: false,
  systemPromptPlacement: "top_level_field",
  defaultModel: "claude-sonnet-4-20250514",
  models: ["claude-sonnet-4-20250514", "claude-3-7-sonnet-latest", "claude-3-5-haiku-latest"],
};

function mapAnthropicMessages(messages: DevMessage[]) {
  const systemText = messages
    .filter((m): m is Extract<DevMessage, { role: "system" }> => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");

  const mapped = messages
    .filter((m) => m.role !== "system")
    .map((m) => {
      if (m.role === "user") {
        return { role: "user", content: m.content };
      }
      if (m.role === "assistant") {
        if (!m.toolCalls?.length) {
          return { role: "assistant", content: m.content };
        }
        const blocks: Array<Record<string, unknown>> = [];
        if (m.content) blocks.push({ type: "text", text: m.content });
        for (const tc of m.toolCalls) {
          let input: unknown = {};
          try {
            input = JSON.parse(tc.argumentsJson || "{}");
          } catch {
            input = {};
          }
          blocks.push({ type: "tool_use", id: tc.id, name: tc.name, input });
        }
        return { role: "assistant", content: blocks };
      }
      return {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: m.toolCallId, content: m.content }],
      };
    });

  return { systemText, mapped };
}

export class AnthropicAdapter implements DevProviderAdapter {
  readonly capabilities = CAPABILITIES;

  buildRequestBody(req: DevTurnRequest): Record<string, unknown> {
    const { systemText, mapped } = mapAnthropicMessages(req.messages);
    const body: Record<string, unknown> = {
      model: req.model || CAPABILITIES.defaultModel,
      max_tokens: req.maxTokens ?? 4096,
      messages: mapped,
      stream: true,
    };
    if (systemText) body.system = systemText;
    if (typeof req.temperature === "number") body.temperature = req.temperature;
    if (req.tools?.length) {
      body.tools = req.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      }));
    }
    return body;
  }

  async *streamTurn(req: DevTurnRequest): AsyncGenerator<DevStreamEvent> {
    const fetchFn = req.fetchImpl || fetch;
    const baseUrl = (req.baseUrl || "https://api.anthropic.com").replace(/\/$/, "");
    const { signal, cleanup, wasTimedOut } = createCombinedSignal(req.signal, req.timeoutMs);

    try {
      const res = await fetchFn(`${baseUrl}/v1/messages`, {
        method: "POST",
        headers: {
          "x-api-key": req.apiKey,
          "anthropic-version": "2023-06-01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(this.buildRequestBody(req)),
        signal,
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        const { code, retryable } = classifyHttpStatus(res.status);
        throw new DevProviderError({
          message: `Anthropic HTTP ${res.status}: ${text || res.statusText}`,
          code,
          provider: "anthropic",
          status: res.status,
          retryable,
          secretsToRedact: [req.apiKey],
        });
      }

      if (!res.body) {
        throw new DevProviderError({
          message: "Anthropic returned an empty stream.",
          code: "PROVIDER_UNAVAILABLE",
          provider: "anthropic",
          retryable: true,
          secretsToRedact: [req.apiKey],
        });
      }

      const activeTools = new Map<number, { id: string; name: string; args: string }>();
      let inputTokens = 0;
      let outputTokens = 0;
      let stopReason: string | undefined;

      for await (const sse of parseSseStream(res.body, signal)) {
        if (!sse.data || sse.data === "[DONE]") continue;
        const evt = JSON.parse(sse.data) as {
          type?: string;
          index?: number;
          message?: { usage?: { input_tokens?: number; output_tokens?: number } };
          content_block?: { type?: string; id?: string; name?: string; input?: unknown };
          delta?: { type?: string; text?: string; partial_json?: string; stop_reason?: string };
          usage?: { output_tokens?: number };
        };

        if (evt.type === "message_start" && evt.message?.usage) {
          inputTokens = evt.message.usage.input_tokens || 0;
        } else if (
          evt.type === "content_block_start" &&
          evt.content_block?.type === "tool_use" &&
          typeof evt.index === "number"
        ) {
          activeTools.set(evt.index, {
            id: evt.content_block.id || `ant_call_${evt.index}`,
            name: evt.content_block.name || "",
            args: "",
          });
        } else if (evt.type === "content_block_delta") {
          if (evt.delta?.type === "text_delta" && evt.delta.text) {
            yield { type: "delta", text: evt.delta.text };
          } else if (
            evt.delta?.type === "input_json_delta" &&
            typeof evt.index === "number" &&
            evt.delta.partial_json
          ) {
            const tool = activeTools.get(evt.index);
            if (tool) tool.args += evt.delta.partial_json;
          }
        } else if (evt.type === "content_block_stop" && typeof evt.index === "number") {
          const tool = activeTools.get(evt.index);
          if (tool) {
            yield {
              type: "tool_call",
              call: { id: tool.id, name: tool.name, argumentsJson: tool.args || "{}" },
            };
            activeTools.delete(evt.index);
          }
        } else if (evt.type === "message_delta") {
          if (evt.delta?.stop_reason) stopReason = evt.delta.stop_reason;
          if (evt.usage?.output_tokens) outputTokens = evt.usage.output_tokens;
        }
      }

      if (inputTokens > 0 || outputTokens > 0) {
        yield { type: "usage", inputTokens, outputTokens };
      }
      yield { type: "done", finishReason: stopReason };
    } catch (err) {
      throw mapProviderFailure(err, "anthropic", req.apiKey, wasTimedOut());
    } finally {
      cleanup();
    }
  }
}
