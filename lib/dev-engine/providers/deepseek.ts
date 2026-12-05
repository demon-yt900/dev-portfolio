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
  provider: "deepseek",
  displayName: "DeepSeek",
  supportsStreaming: true,
  supportsToolCalling: true,
  supportsParallelToolCalls: true,
  supportsStrictJsonSchema: false,
  supportsReasoningStream: true,
  systemPromptPlacement: "system_message",
  defaultModel: "deepseek-chat",
  models: ["deepseek-chat", "deepseek-reasoner"],
};

function mapMessages(messages: DevMessage[]) {
  return messages.map((m) => {
    if (m.role === "assistant" && m.toolCalls?.length) {
      return {
        role: "assistant",
        content: m.content || "",
        tool_calls: m.toolCalls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: { name: tc.name, arguments: tc.argumentsJson },
        })),
      };
    }
    if (m.role === "tool") {
      return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
    }
    return { role: m.role, content: m.content };
  });
}

export class DeepSeekAdapter implements DevProviderAdapter {
  readonly capabilities = CAPABILITIES;

  buildRequestBody(req: DevTurnRequest): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: req.model || CAPABILITIES.defaultModel,
      messages: mapMessages(req.messages),
      stream: true,
    };
    if (typeof req.maxTokens === "number") body.max_tokens = req.maxTokens;
    if (typeof req.temperature === "number") body.temperature = req.temperature;
    if (req.tools?.length) {
      body.tools = req.tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
    }
    return body;
  }

  async *streamTurn(req: DevTurnRequest): AsyncGenerator<DevStreamEvent> {
    const fetchFn = req.fetchImpl || fetch;
    const baseUrl = (req.baseUrl || "https://api.deepseek.com").replace(/\/$/, "");
    const { signal, cleanup, wasTimedOut } = createCombinedSignal(req.signal, req.timeoutMs);

    try {
      const res = await fetchFn(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${req.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(this.buildRequestBody(req)),
        signal,
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        const { code, retryable } = classifyHttpStatus(res.status);
        throw new DevProviderError({
          message: `DeepSeek HTTP ${res.status}: ${text || res.statusText}`,
          code,
          provider: "deepseek",
          status: res.status,
          retryable,
          secretsToRedact: [req.apiKey],
        });
      }

      if (!res.body) {
        throw new DevProviderError({
          message: "DeepSeek returned an empty stream.",
          code: "PROVIDER_UNAVAILABLE",
          provider: "deepseek",
          retryable: true,
          secretsToRedact: [req.apiKey],
        });
      }

      const toolAccum = new Map<number, { id: string; name: string; args: string }>();
      let finishReason: string | undefined;

      for await (const sse of parseSseStream(res.body, signal)) {
        if (sse.data === "[DONE]") break;
        const parsed = JSON.parse(sse.data) as {
          choices?: Array<{
            delta?: {
              content?: string;
              reasoning_content?: string;
              tool_calls?: Array<{
                index: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
            finish_reason?: string | null;
          }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };

        if (parsed.usage) {
          yield {
            type: "usage",
            inputTokens: parsed.usage.prompt_tokens || 0,
            outputTokens: parsed.usage.completion_tokens || 0,
          };
        }

        const choice = parsed.choices?.[0];
        if (!choice) continue;
        if (choice.finish_reason) finishReason = choice.finish_reason;
        if (choice.delta?.reasoning_content) {
          yield { type: "reasoning", text: choice.delta.reasoning_content };
        }
        if (choice.delta?.content) {
          yield { type: "delta", text: choice.delta.content };
        }
        for (const tc of choice.delta?.tool_calls || []) {
          const entry = toolAccum.get(tc.index) || {
            id: tc.id || `ds_call_${tc.index}`,
            name: "",
            args: "",
          };
          if (tc.id) entry.id = tc.id;
          if (tc.function?.name) entry.name += tc.function.name;
          if (tc.function?.arguments) entry.args += tc.function.arguments;
          toolAccum.set(tc.index, entry);
        }
      }

      for (const [, tc] of [...toolAccum.entries()].sort((a, b) => a[0] - b[0])) {
        yield {
          type: "tool_call",
          call: { id: tc.id, name: tc.name, argumentsJson: tc.args || "{}" },
        };
      }
      yield { type: "done", finishReason };
    } catch (err) {
      throw mapProviderFailure(err, "deepseek", req.apiKey, wasTimedOut());
    } finally {
      cleanup();
    }
  }
}
