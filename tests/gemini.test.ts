import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildGeminiBody,
  cleanMessages,
  extractGeminiText,
  friendlyProviderError,
  geminiFallbackModel,
  geminiModel,
  offTopicReply,
} from "../lib/gemini";

describe("Gemini helpers", () => {
  it("drops leading assistant turns and bounds history", () => {
    const messages = cleanMessages([
      { role: "assistant", content: "stale greeting" },
      { role: "user", content: "hello" },
      { role: "assistant", content: "hi" },
      { role: "user", content: "what projects?" },
    ]);
    assert.deepEqual(messages, [
      { role: "user", content: "hello" },
      { role: "assistant", content: "hi" },
      { role: "user", content: "what projects?" },
    ]);
  });

  it("maps assistant roles to Gemini model roles", () => {
    const body = buildGeminiBody({
      mode: "projects",
      messages: [
        { role: "user", content: "hi" },
        { role: "assistant", content: "hello" },
      ],
    }) as {
      contents: { role: string; parts: { text: string }[] }[];
      systemInstruction: { parts: { text: string }[] };
      generationConfig: { thinkingConfig: { thinkingBudget: number } };
    };
    assert.equal(body.contents[0].role, "user");
    assert.equal(body.contents[1].role, "model");
    assert.match(body.systemInstruction.parts[0].text, /Gemi 2\.0/);
    assert.equal(body.generationConfig.thinkingConfig.thinkingBudget, 0);
  });

  it("extracts streamed text and ignores empty parts", () => {
    const text = extractGeminiText({
      candidates: [
        {
          content: {
            parts: [{ text: "Hello " }, { text: "" }, { thoughtSignature: "x" }, { text: "Dev" }],
          },
        },
      ],
    });
    assert.equal(text, "Hello Dev");
  });

  it("redirects obviously unrelated questions", () => {
    assert.match(String(offTopicReply("Who is the president of the USA?")), /portfolio/i);
    assert.match(String(offTopicReply("Write me a poem about the moon")), /portfolio/i);
    assert.match(String(offTopicReply("What is the capital of France?")), /portfolio/i);
    assert.equal(offTopicReply("Tell me about Gemi 2.0"), null);
    assert.equal(offTopicReply("What tools are available on this website?"), null);
    assert.equal(offTopicReply("How can I contact Dev?"), null);
  });

  it("uses a fast verified default model with a quality fallback", () => {
    assert.equal(geminiModel(), "gemini-3.1-flash-lite");
    assert.equal(geminiFallbackModel(), "gemini-3.5-flash");
  });

  it("returns honest provider error messages", () => {
    assert.match(friendlyProviderError(401), /API key/i);
    assert.match(friendlyProviderError(404), /model/i);
    assert.match(friendlyProviderError(429), /rate limiting/i);
    assert.match(friendlyProviderError(503), /temporarily unavailable/i);
  });
});
