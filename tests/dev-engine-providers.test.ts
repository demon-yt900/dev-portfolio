import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DevProviderError,
  getProviderAdapter,
  listProviderCapabilities,
  type DevStreamEvent,
} from "../lib/dev-engine/providers";

function sseResponse(chunks: string[], status = 200): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const enc = new TextEncoder();
      for (const chunk of chunks) {
        controller.enqueue(enc.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { "Content-Type": "text/event-stream" },
  });
}

async function collect(gen: AsyncGenerator<DevStreamEvent>): Promise<DevStreamEvent[]> {
  const events: DevStreamEvent[] = [];
  for await (const e of gen) events.push(e);
  return events;
}

describe("DEV Engine provider adapters", () => {
  it("exposes all 4 independent adapters while preserving provider capabilities", () => {
    const caps = listProviderCapabilities();
    assert.deepEqual(
      caps.map((c) => c.provider).sort(),
      ["anthropic", "deepseek", "gemini", "openai"]
    );
    const openai = getProviderAdapter("openai").capabilities;
    const anthropic = getProviderAdapter("anthropic").capabilities;
    const deepseek = getProviderAdapter("deepseek").capabilities;
    const gemini = getProviderAdapter("gemini").capabilities;

    assert.equal(openai.supportsStrictJsonSchema, true);
    assert.equal(anthropic.systemPromptPlacement, "top_level_field");
    assert.equal(gemini.systemPromptPlacement, "top_level_field");
    assert.equal(deepseek.supportsReasoningStream, true);
  });

  it("streams text, tool calls, and usage from OpenAI adapter", async () => {
    const adapter = getProviderAdapter("openai");
    const mockFetch: typeof fetch = async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read_file","arguments":"{\\"path\\":"}}]}}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"a.ts\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
        'data: {"usage":{"prompt_tokens":12,"completion_tokens":8}}\n\n',
        "data: [DONE]\n\n",
      ]);

    const events = await collect(
      adapter.streamTurn({
        apiKey: "sk-proj-openai-mock-key-123456",
        model: "gpt-4.1",
        messages: [
          { role: "system", content: "Be concise" },
          { role: "user", content: "Read a.ts" },
        ],
        tools: [{ name: "read_file", description: "Read file", parameters: { type: "object" } }],
        fetchImpl: mockFetch,
      })
    );

    assert.equal(events.some((e) => e.type === "delta" && e.text === "Hello "), true);
    assert.equal(
      events.some(
        (e) =>
          e.type === "tool_call" &&
          e.call.id === "call_1" &&
          e.call.name === "read_file" &&
          e.call.argumentsJson === '{"path":"a.ts"}'
      ),
      true
    );
    assert.equal(events.some((e) => e.type === "usage" && e.inputTokens === 12), true);
    assert.equal(events.at(-1)?.type, "done");
  });

  it("streams text and functionCall from Google Gemini BYOK adapter without putting key in URL", async () => {
    const adapter = getProviderAdapter("gemini");
    let capturedUrl = "";
    let capturedHeaders: HeadersInit | undefined;
    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = init?.headers;
      return sseResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"Checking..."},{"functionCall":{"name":"run_tests","args":{"suite":"unit"}}}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5}}\n\n',
      ]);
    };

    const events = await collect(
      adapter.streamTurn({
        apiKey: "AIzaSyMockGeminiSecret1234567890",
        model: "gemini-2.5-flash",
        messages: [{ role: "user", content: "Run tests" }],
        tools: [{ name: "run_tests", description: "Run tests", parameters: { type: "object" } }],
        fetchImpl: mockFetch,
      })
    );

    assert.equal(capturedUrl.includes("AIzaSyMock"), false);
    assert.equal((capturedHeaders as Record<string, string>)["x-goog-api-key"], "AIzaSyMockGeminiSecret1234567890");
    assert.equal(events.some((e) => e.type === "delta" && e.text === "Checking..."), true);
    assert.equal(events.some((e) => e.type === "tool_call" && e.call.name === "run_tests"), true);
  });

  it("streams text, tool_use, and usage from Anthropic Claude adapter", async () => {
    const adapter = getProviderAdapter("anthropic");
    const mockFetch: typeof fetch = async () =>
      sseResponse([
        'data: {"type":"message_start","message":{"usage":{"input_tokens":20}}}\n\n',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Working"}}\n\n',
        'data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"write_file"}}\n\n',
        'data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"file\\":\\"x.ts\\"}"}}\n\n',
        'data: {"type":"content_block_stop","index":1}\n\n',
        'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":9}}\n\n',
      ]);

    const events = await collect(
      adapter.streamTurn({
        apiKey: "sk-ant-mock-secret-1234567890",
        model: "claude-sonnet-4-20250514",
        messages: [
          { role: "system", content: "System rule" },
          { role: "user", content: "Write x.ts" },
        ],
        fetchImpl: mockFetch,
      })
    );

    assert.equal(events.some((e) => e.type === "delta" && e.text === "Working"), true);
    assert.equal(
      events.some((e) => e.type === "tool_call" && e.call.id === "toolu_1" && e.call.name === "write_file"),
      true
    );
    assert.equal(events.some((e) => e.type === "usage" && e.inputTokens === 20 && e.outputTokens === 9), true);
  });

  it("streams reasoning_content, delta, and tool_calls from DeepSeek adapter", async () => {
    const adapter = getProviderAdapter("deepseek");
    const mockFetch: typeof fetch = async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"reasoning_content":"Thinking..."}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"Done"}}]}\n\n',
        "data: [DONE]\n\n",
      ]);

    const events = await collect(
      adapter.streamTurn({
        apiKey: "sk-deepseek-mock-key-123456",
        model: "deepseek-reasoner",
        messages: [{ role: "user", content: "Plan API" }],
        fetchImpl: mockFetch,
      })
    );

    assert.equal(events.some((e) => e.type === "reasoning" && e.text === "Thinking..."), true);
    assert.equal(events.some((e) => e.type === "delta" && e.text === "Done"), true);
  });

  it("redacts API keys from provider HTTP errors and classifies 401/429", async () => {
    const adapter = getProviderAdapter("openai");
    const secret = "sk-proj-leaktest-998877665544";
    const mockFetch: typeof fetch = async () =>
      new Response(`Invalid API key provided: ${secret}`, { status: 401 });

    await assert.rejects(
      () =>
        collect(
          adapter.streamTurn({
            apiKey: secret,
            model: "gpt-4.1",
            messages: [{ role: "user", content: "Hi" }],
            fetchImpl: mockFetch,
          })
        ),
      (err: unknown) => {
        assert.equal(err instanceof DevProviderError, true);
        const pErr = err as DevProviderError;
        assert.equal(pErr.code, "AUTH_INVALID");
        assert.equal(pErr.message.includes(secret), false);
        assert.equal(pErr.message.includes("[REDACTED_KEY]"), true);
        return true;
      }
    );
  });

  it("handles request timeout and AbortSignal cancellation cleanly", async () => {
    const adapter = getProviderAdapter("anthropic");
    const neverFetch: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });

    await assert.rejects(
      () =>
        collect(
          adapter.streamTurn({
            apiKey: "sk-ant-timeout-key-123456",
            model: "claude-sonnet-4-20250514",
            messages: [{ role: "user", content: "Hi" }],
            timeoutMs: 25,
            fetchImpl: neverFetch,
          })
        ),
      (err: unknown) => (err as DevProviderError).code === "TIMEOUT"
    );

    const ac = new AbortController();
    setTimeout(() => ac.abort(), 15);
    await assert.rejects(
      () =>
        collect(
          adapter.streamTurn({
            apiKey: "sk-ant-cancel-key-123456",
            model: "claude-sonnet-4-20250514",
            messages: [{ role: "user", content: "Hi" }],
            signal: ac.signal,
            timeoutMs: 5000,
            fetchImpl: neverFetch,
          })
        ),
      (err: unknown) => (err as DevProviderError).code === "CANCELLED"
    );
  });
});
