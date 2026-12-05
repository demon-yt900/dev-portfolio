import type { DevProviderId } from "../vault";
import { AnthropicAdapter } from "./anthropic";
import { DeepSeekAdapter } from "./deepseek";
import { GeminiByokAdapter } from "./gemini";
import { OpenAiAdapter } from "./openai";
import type { DevProviderAdapter, DevProviderCapabilities } from "./types";

const ADAPTERS: Record<DevProviderId, DevProviderAdapter> = {
  openai: new OpenAiAdapter(),
  gemini: new GeminiByokAdapter(),
  anthropic: new AnthropicAdapter(),
  deepseek: new DeepSeekAdapter(),
};

export function getProviderAdapter(provider: DevProviderId): DevProviderAdapter {
  const adapter = ADAPTERS[provider];
  if (!adapter) {
    throw new Error(`Unsupported Development Engine provider: ${String(provider)}`);
  }
  return adapter;
}

export function listProviderCapabilities(): DevProviderCapabilities[] {
  return Object.values(ADAPTERS).map((a) => a.capabilities);
}

export * from "./types";
