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
  provider: "gemini",
  displayName: "Google Gemini",
  supportsStreaming: true,
  supportsToolCalling: true,
  supportsParallelToolCalls: true,
  supportsStrictJsonSchema: false,
  supportsReasoningStream: false,
  systemPromptPlacement: "top_level_field",
  defaultModel: "gemini-2.5-flash",
  models: ["gemini-2.5-flash", "gemini-2.5-pro"],
};

function mapGeminiPayload(messages: DevMessage[]) {
  const systemParts = messages
    .filter((m): m is Extract<DevMessage, { role: "system" }> => m.role === "system")
    .map((m) => ({ text: m.content }));

  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => {
      if (m.role === "user") {
        return { role: "user", parts: [{ text: m.content }] };
      }
      if (m.role === "assistant") {
        const parts: Array<Record<string, unknown>> = [];
        if (m.content) parts.push({ text: m.content });
        for (const tc of m.toolCalls || []) {
          let args: unknown = {};
          try {
            args = JSON.parse(tc.argumentsJson || "{}");
          } catch {
            args = {};
          }
          parts.push({ functionCall: { name: tc.name, args } });
        }
        return { role: "model", parts };
      }
      // tool result
      let responseObj: unknown = { result: m.content };
      try {
        responseObj = JSON.parse(m.content);
      } catch {
        responseObj = { result: m.content };
      }
      return {
        role: "user",
        parts: [{ functionResponse: { name: m.name, response: responseObj } }],
      };
    });

  return { systemParts, contents };
}

export class GeminiByokAdapter implements DevProviderAdapter {
  readonly capabilities = CAPABILITIES;

  buildRequestBody(req: DevTurnRequest): Record<string, unknown> {
    const { systemParts, contents } = mapGeminiPayload(req.messages);
    const generationConfig: Record<string, unknown> = {};
    if (typeof req.maxTokens === "number") generationConfig.maxOutputTokens = req.maxTokens;
    if (typeof req.temperature === "number") generationConfig.temperature = req.temperature;

    const body: Record<string, unknown> = { contents };
    if (systemParts.length > 0) {
      body.systemInstruction = { parts: systemParts };
    }
    if (Object.keys(generationConfig).length > 0) {
      body.generationConfig = generationConfig;
    }
    if (req.tools?.length) {
      body.tools = [
        {
          functionDeclarations: req.tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          })),
        },
      ];
    }
    return body;
  }

  async *streamTurn(req: DevTurnRequest): AsyncGenerator<DevStreamEvent> {
    const fetchFn = req.fetchImpl || fetch;
    const baseUrl = (
      req.baseUrl || "https://generativelanguage.googleapis.com/v1beta"
    ).replace(/\/$/, "");
    const model = encodeURIComponent(req.model || CAPABILITIES.defaultModel);
    const { signal, cleanup, wasTimedOut } = createCombinedSignal(req.signal, req.timeoutMs);

    try {
      const res = await fetchFn(
        `${baseUrl}/models/${model}:streamGenerateContent?alt=sse`,
        {
          method: "POST",
          headers: {
            "x-goog-api-key": req.apiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(this.buildRequestBody(req)),
          signal,
        }
      );

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        const { code, retryable } = classifyHttpStatus(res.status);
        throw new DevProviderError({
          message: `Gemini HTTP ${res.status}: ${text || res.statusText}`,
          code,
          provider: "gemini",
          status: res.status,
          retryable,
          secretsToRedact: [req.apiKey],
        });
      }

      if (!res.body) {
        throw new DevProviderError({
          message: "Gemini returned an empty stream.",
          code: "PROVIDER_UNAVAILABLE",
          provider: "gemini",
          retryable: true,
          secretsToRedact: [req.apiKey],
        });
      }

      let callSeq = 0;
      let finishReason: string | undefined;

      for await (const sse of parseSseStream(res.body, signal)) {
        if (!sse.data || sse.data === "[DONE]") continue;
        const parsed = JSON.parse(sse.data) as {
          candidates?: Array<{
            content?: {
              parts?: Array<{
                text?: string;
                functionCall?: { name: string; args?: Record<string, unknown> };
              }>;
            };
            finishReason?: string;
          }>;
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        };

        if (parsed.usageMetadata) {
          yield {
            type: "usage",
            inputTokens: parsed.usageMetadata.promptTokenCount || 0,
            outputTokens: parsed.usageMetadata.candidatesTokenCount || 0,
          };
        }

        const cand = parsed.candidates?.[0];
        if (!cand) continue;
        if (cand.finishReason) finishReason = cand.finishReason;
        for (const part of cand.content?.parts || []) {
          if (part.text) {
            yield { type: "delta", text: part.text };
          }
          if (part.functionCall?.name) {
            callSeq += 1;
            yield {
              type: "tool_call",
              call: {
                id: `gem_call_${callSeq}`,
                name: part.functionCall.name,
                argumentsJson: JSON.stringify(part.functionCall.args || {}),
              },
            };
          }
        }
      }

      yield { type: "done", finishReason };
    } catch (err) {
      throw mapProviderFailure(err, "gemini", req.apiKey, wasTimedOut());
    } finally {
      cleanup();
    }
  }
}
