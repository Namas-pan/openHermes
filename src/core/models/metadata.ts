/** Model metadata — context lengths and capabilities.
 *
 * Ported from Hermes model_metadata.py.
 * Uses longest-key-first substring matching for model family detection.
 */

import type { ModelCapabilities, Provider } from "./types.js";

// ── Default context lengths (longest key first for substring matching) ──

export const DEFAULT_CONTEXT_LENGTHS: Record<string, number> = {
  // Claude 4
  "claude-opus-4": 200000,
  "claude-sonnet-4": 200000,
  "claude-4": 200000,
  // Claude 3.5/3
  "claude-3.5-sonnet": 200000,
  "claude-3.5-haiku": 200000,
  "claude-3-opus": 200000,
  "claude-3-sonnet": 200000,
  "claude-3-haiku": 200000,
  "claude-3": 200000,
  "claude": 200000,
  // GPT-4.1
  "gpt-4.1": 1047576,
  "gpt-4.1-mini": 1047576,
  "gpt-4.1-nano": 1047576,
  // GPT-4o
  "gpt-4o": 128000,
  "gpt-4o-mini": 128000,
  // o3/o4
  "o3": 200000,
  "o3-mini": 200000,
  "o4-mini": 200000,
  // GPT-4
  "gpt-4-turbo": 128000,
  "gpt-4-0125": 128000,
  "gpt-4-1106": 128000,
  "gpt-4": 8192,
  // GPT-3.5
  "gpt-3.5": 16385,
  // Gemini
  "gemini-2.5-pro": 1048576,
  "gemini-2.5-flash": 1048576,
  "gemini-2.0-flash": 1048576,
  "gemini-1.5-pro": 2097152,
  "gemini-1.5-flash": 1048576,
  "gemini": 1048576,
  // DeepSeek
  "deepseek-chat": 131072,
  "deepseek-reasoner": 131072,
  "deepseek": 131072,
  // Mistral
  "mistral-large": 131072,
  "mistral-medium": 32768,
  "mistral-small": 32768,
  "mistral": 32768,
  // Llama
  "llama-3.3-70b": 131072,
  "llama-3.1-405b": 131072,
  "llama-3.1-70b": 131072,
  "llama-3.1-8b": 131072,
  "llama": 8192,
  // Qwen
  "qwen3": 131072,
  "qwen2.5": 131072,
  "qwen": 32768,
  // Default fallback
  "default": 128000,
};

// ── Default model capabilities ──

const DEFAULT_CAPABILITIES: ModelCapabilities = {
  contextLength: 128000,
  maxOutputTokens: 4096,
  supportsToolUse: true,
  supportsStreaming: true,
  supportsVision: false,
  supportsCaching: false,
  supportsThinking: false,
};

const CAPABILITY_OVERRIDES: Record<string, Partial<ModelCapabilities>> = {
  "claude-opus-4": { maxOutputTokens: 32768, supportsVision: true, supportsCaching: true, supportsThinking: true },
  "claude-sonnet-4": { maxOutputTokens: 16384, supportsVision: true, supportsCaching: true, supportsThinking: true },
  "claude-3.5-sonnet": { maxOutputTokens: 8192, supportsVision: true, supportsCaching: true },
  "claude-3.5-haiku": { maxOutputTokens: 8192, supportsVision: true, supportsCaching: true },
  "claude-3-opus": { maxOutputTokens: 4096, supportsVision: true, supportsCaching: true },
  "gpt-4o": { maxOutputTokens: 16384, supportsVision: true },
  "gpt-4o-mini": { maxOutputTokens: 16384, supportsVision: true },
  "gpt-4.1": { maxOutputTokens: 32768, supportsVision: true },
  "gpt-4.1-mini": { maxOutputTokens: 32768, supportsVision: true },
  "gpt-4.1-nano": { maxOutputTokens: 32768, supportsVision: true },
  "o3": { maxOutputTokens: 100000, supportsVision: true },
  "o3-mini": { maxOutputTokens: 65536 },
  "o4-mini": { maxOutputTokens: 100000, supportsVision: true },
  "gemini-2.5-pro": { maxOutputTokens: 65536, supportsVision: true, supportsCaching: true },
  "gemini-2.5-flash": { maxOutputTokens: 65536, supportsVision: true, supportsCaching: true },
  "gemini-2.0-flash": { maxOutputTokens: 65536, supportsVision: true, supportsCaching: true },
  "deepseek-chat": { maxOutputTokens: 8192 },
  "deepseek-reasoner": { maxOutputTokens: 8192, supportsThinking: true },
};

// ── Provider detection ──

const URL_TO_PROVIDER: Record<string, Provider> = {
  "api.openai.com": "openai",
  "api.anthropic.com": "anthropic",
  "generativelanguage.googleapis.com": "google",
  "openrouter.ai": "openrouter",
  "api.mistral.ai": "mistral",
  "api.deepseek.com": "deepseek",
};

const PROVIDER_PREFIXES: Record<string, Provider> = {
  "openai:": "openai",
  "anthropic:": "anthropic",
  "google:": "google",
  "deepseek:": "deepseek",
  "openrouter:": "openrouter",
  "mistral:": "mistral",
};

// ── Public API ──

/** Get context length for a model by substring matching (longest key first). */
export function getContextLength(model: string): number {
  const lower = model.toLowerCase();
  // Sort keys by length descending for longest match
  const keys = Object.keys(DEFAULT_CONTEXT_LENGTHS).sort(
    (a, b) => b.length - a.length,
  );
  for (const key of keys) {
    if (lower.includes(key)) {
      return DEFAULT_CONTEXT_LENGTHS[key];
    }
  }
  return DEFAULT_CONTEXT_LENGTHS["default"]!;
}

/** Get capabilities for a model. */
export function getModelCapabilities(model: string): ModelCapabilities {
  const lower = model.toLowerCase();
  const contextLength = getContextLength(model);

  // Start with defaults overridden by context length
  const caps: ModelCapabilities = { ...DEFAULT_CAPABILITIES, contextLength };

  // Apply capability overrides (longest key first)
  const overrideKeys = Object.keys(CAPABILITY_OVERRIDES).sort(
    (a, b) => b.length - a.length,
  );
  for (const key of overrideKeys) {
    if (lower.includes(key)) {
      return { ...caps, ...CAPABILITY_OVERRIDES[key]!, contextLength };
    }
  }

  return caps;
}

/** Resolve provider from a base URL. */
export function resolveProvider(baseUrl: string): Provider {
  try {
    const url = new URL(baseUrl);
    const host = url.hostname.toLowerCase();

    // Direct match
    for (const [domain, provider] of Object.entries(URL_TO_PROVIDER)) {
      if (host === domain || host.endsWith(`.${domain}`)) {
        return provider;
      }
    }

    // Common patterns
    if (host.includes("localhost") || host.includes("127.0.0.1"))
      return "local";
    if (host.includes("openai")) return "openai";
    if (host.includes("anthropic")) return "anthropic";
  } catch {
    // Not a URL, check prefix
    for (const [prefix, provider] of Object.entries(PROVIDER_PREFIXES)) {
      if (baseUrl.toLowerCase().startsWith(prefix)) return provider;
    }
  }

  return "unknown";
}
