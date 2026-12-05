/**
 * Google Gemini integration. Server-only: this module reads GEMINI_API_KEY and
 * must never be imported by a client component.
 */

import { buildSystemPrompt } from "./portfolio-knowledge";
import type { AssistantMode } from "./assistant-config";

export const GEMINI_DEFAULT_MODEL = "gemini-3.1-flash-lite";
export const GEMINI_DEFAULT_FALLBACK = "gemini-3.5-flash";
export const GEMINI_DEFAULT_BASE = "https://generativelanguage.googleapis.com";

export type ChatMessage = { role: "user" | "assistant"; content: string };

export function geminiConfigured(): boolean {
  if (process.env.GEMINI_API_KEY?.trim()) return true;
  for (let i = 1; i <= 20; i += 1) {
    const suffix = String(i).padStart(2, "0");
    if (process.env[`GEMINI_API_KEY_${suffix}`]?.trim()) return true;
  }
  return false;
}

/**
 * Redact Google API keys and explicit secrets from error strings or stored
 * logs so credentials never leak to clients, Redis records, or runtime logs.
 */
export function redactSecrets(text: string, extraSecrets: string[] = []): string {
  if (!text) return "";
  let out = text.replace(/AIza[0-9A-Za-z_-]{16,}/g, "[REDACTED_KEY]");
  for (const secret of extraSecrets) {
    const trimmed = secret.trim();
    if (trimmed.length >= 12 && out.includes(trimmed)) {
      out = out.split(trimmed).join("[REDACTED_KEY]");
    }
  }
  return out;
}

export function geminiModel(): string {
  return (process.env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL).trim();
}

/**
 * Secondary model used only when the primary returns a transient capacity
 * error (429/5xx) or is unavailable (404) before any content is streamed.
 */
export function geminiFallbackModel(): string {
  return (process.env.GEMINI_FALLBACK_MODEL || GEMINI_DEFAULT_FALLBACK).trim();
}

export function geminiBaseUrl(): string {
  return (process.env.GEMINI_BASE_URL || GEMINI_DEFAULT_BASE).replace(/\/+$/, "");
}

export function maxOutputTokens(): number {
  const raw = Number(process.env.AI_MAX_OUTPUT_TOKENS);
  if (!Number.isFinite(raw)) return 1200;
  return Math.max(128, Math.min(2048, Math.floor(raw)));
}

export function geminiStreamUrl(model = geminiModel()): string {
  return `${geminiBaseUrl()}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
}

export function geminiHeaders(key = process.env.GEMINI_API_KEY || ""): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-goog-api-key": key,
  };
}

/**
 * Keep the prompt bounded so a single request cannot produce an unbounded
 * provider bill. The route also validates lengths; this is defence in depth.
 */
export function cleanMessages(messages: unknown): ChatMessage[] {
  if (!Array.isArray(messages)) return [];
  const cleaned = messages
    .filter((item): item is ChatMessage => {
      if (!item || typeof item !== "object") return false;
      const message = item as Partial<ChatMessage>;
      return (
        (message.role === "user" || message.role === "assistant") &&
        typeof message.content === "string" &&
        message.content.trim().length > 0
      );
    })
    .slice(-16)
    .map((message) => ({
      role: message.role,
      content: message.content.trim().slice(0, 4000),
    }));

  // Gemini expects the first content turn to be from the user. Drop leading
  // assistant turns that can appear after trimming a long conversation.
  while (cleaned.length && cleaned[0].role !== "user") cleaned.shift();

  let budget = 12_000;
  const bounded: ChatMessage[] = [];
  for (const message of cleaned) {
    if (budget <= 0) break;
    const content = message.content.slice(0, budget);
    budget -= content.length;
    bounded.push({ role: message.role, content });
  }
  return bounded;
}

export function buildGeminiBody(input: {
  mode: AssistantMode;
  messages: ChatMessage[];
  prompt?: string;
}): Record<string, unknown> {
  const { mode, messages, prompt } = input;
  const contents: { role: "user" | "model"; parts: { text: string }[] }[] = [];

  const source = messages.length
    ? messages
    : prompt
    ? [{ role: "user" as const, content: prompt }]
    : [];

  for (const message of source) {
    contents.push({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    });
  }

  return {
    systemInstruction: { parts: [{ text: buildSystemPrompt(mode) }] },
    contents,
    generationConfig: {
      temperature: 0.35,
      topP: 0.9,
      maxOutputTokens: maxOutputTokens(),
      // Gemini 3 Flash supports a zero thinking budget. This keeps answers
      // fast and prevents hidden reasoning tokens from consuming the output
      // budget (verified against the live API).
      thinkingConfig: { thinkingBudget: 0 },
    },
    safetySettings: [
      { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
      { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
      { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
      { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
    ],
  };
}

/**
 * Build a continuation request after a mid-stream interruption. Preserves the
 * partial model output and instructs Gemini to continue without repeating.
 */
export function buildContinueGeminiBody(input: {
  mode: AssistantMode;
  messages: ChatMessage[];
  partialText: string;
}): Record<string, unknown> {
  const base = buildGeminiBody({ mode: input.mode, messages: input.messages });
  const contents = (base.contents as { role: "user" | "model"; parts: { text: string }[] }[]) || [];
  const clippedPartial = input.partialText.slice(-8000);
  if (clippedPartial.trim()) {
    contents.push({ role: "model", parts: [{ text: clippedPartial }] });
    contents.push({
      role: "user",
      parts: [
        {
          text: "Continue strictly from the exact point where your previous response stopped. Do not repeat earlier sentences.",
        },
      ],
    });
  }
  return { ...base, contents };
}

export type GeminiUsage = {
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
};

/** Extract token usage metadata from a Gemini SSE JSON payload. */
export function extractGeminiUsage(payload: unknown): GeminiUsage | null {
  if (!payload || typeof payload !== "object") return null;
  const meta = (payload as { usageMetadata?: unknown }).usageMetadata;
  if (!meta || typeof meta !== "object") return null;
  const m = meta as {
    promptTokenCount?: unknown;
    candidatesTokenCount?: unknown;
    totalTokenCount?: unknown;
  };
  const promptTokens = typeof m.promptTokenCount === "number" ? m.promptTokenCount : 0;
  const outputTokens = typeof m.candidatesTokenCount === "number" ? m.candidatesTokenCount : 0;
  const totalTokens =
    typeof m.totalTokenCount === "number" ? m.totalTokenCount : promptTokens + outputTokens;
  if (promptTokens === 0 && outputTokens === 0 && totalTokens === 0) return null;
  return { promptTokens, outputTokens, totalTokens };
}

/**
 * Estimated per-1M-token USD pricing for budget guardrails only.
 * Not an official invoice; actual billing depends on Google Cloud tier.
 */
export const ESTIMATED_MODEL_PRICING_USD_PER_1M: Record<
  string,
  { input: number; output: number }
> = {
  "gemini-3.1-flash-lite": { input: 0.075, output: 0.3 },
  "gemini-3.5-flash": { input: 0.15, output: 0.6 },
  "gemini-2.5-flash": { input: 0.15, output: 0.6 },
  "gemini-2.5-flash-lite": { input: 0.075, output: 0.3 },
};

export function estimateGeminiCostUsd(
  model: string,
  promptTokens: number,
  outputTokens: number
): number {
  const rates = ESTIMATED_MODEL_PRICING_USD_PER_1M[model] || { input: 0.15, output: 0.6 };
  return (promptTokens * rates.input + outputTokens * rates.output) / 1_000_000;
}

/** Extract text from one Gemini SSE JSON payload. */
export function extractGeminiText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const candidates = (payload as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || !candidates.length) return "";
  const content = (candidates[0] as { content?: { parts?: unknown } }).content;
  if (!content || !Array.isArray(content.parts)) return "";
  return content.parts
    .map((part) => {
      if (!part || typeof part !== "object") return "";
      const text = (part as { text?: unknown }).text;
      return typeof text === "string" ? text : "";
    })
    .join("");
}

export function isBlockedBySafety(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const candidates = (payload as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || !candidates.length) return false;
  const reason = (candidates[0] as { finishReason?: unknown }).finishReason;
  return reason === "SAFETY" || reason === "PROHIBITED_CONTENT" || reason === "BLOCKLIST";
}

export function friendlyProviderError(status: number): string {
  if (status === 400) return "Gemini rejected the request. Check GEMINI_MODEL and the message format.";
  if (status === 401 || status === 403) return "Gemini rejected the configured API key. Update GEMINI_API_KEY on the server.";
  if (status === 404) return "The configured Gemini model is not available. Set GEMINI_MODEL to a supported model.";
  if (status === 429) return "Gemini is rate limiting requests right now. Please try again in a minute.";
  if (status >= 500) return "Gemini is temporarily unavailable. Please try again shortly.";
  return `Gemini returned HTTP ${status}. Please try again.`;
}

const PORTFOLIO_TERMS =
  /\b(dev|developer|portfolio|project|projects|gemi|indfood|skill|skills|tech|react|next\.?js|node|python|javascript|typescript|ai|bot|bots|telegram|binary|studio|tool|tools|playground|universe|creative|api|terminal|knowledge|contact|email|instagram|github|website|site|ecosystem|qr|dashboard|setting|settings|resume|freelance|collab|collaboration|hire|experience|background)\b/i;

const OFF_TOPIC =
  /\b(politics|political|election|president|prime minister|government|minister|movie|film|bollywood|hollywood|actor|actress|song|lyrics|celebrity|cricket|football|soccer|ipl|match|weather|temperature|capital of|geography|history of|math|equation|homework|essay|poem|story|health|doctor|medicine|stock|crypto|invest|news|joke|horoscope|astrology|recipe|cook|travel|hotel|flight|who won|latest news|world cup)\b/i;

/**
 * A conservative fast path for obviously unrelated questions. It only fires
 * when the message contains an off-topic category AND no portfolio term, so
 * relevant questions still reach Gemini. The system prompt remains the primary
 * scope control for subtle cases.
 */
export function offTopicReply(message: string): string | null {
  const text = message.trim();
  if (!text) return null;
  if (PORTFOLIO_TERMS.test(text)) return null;
  if (!OFF_TOPIC.test(text)) return null;
  return "I'm here to help with Dev's portfolio and this website. I can tell you about his projects, skills, the tools available here, or how to get in touch. Try one of those instead. 🙂";
}
