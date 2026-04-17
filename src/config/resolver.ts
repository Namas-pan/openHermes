/** Model reference resolver — parse "provider/model-id" and create adapters.
 *
 * Aligns with OpenClaw's model reference format while keeping
 * OpenHermes adapter creation simple.
 */

import type { ModelApi, ProviderConfig, ModelDefinition, ModelsConfig } from "./types.js";
import type { ModelAdapter } from "../agent/adapters/base.js";
import { OpenAIAdapter } from "../agent/adapters/openai.js";
import { AnthropicAdapter } from "../agent/adapters/anthropic.js";

/** Default base URLs per API protocol. */
const DEFAULT_BASE_URLS: Record<ModelApi, string> = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com",
  ollama: "http://localhost:11434",
};

/** Result of resolving a model reference. */
export interface ResolvedModelRef {
  providerName: string;
  providerConfig: ProviderConfig;
  modelId: string;
  modelDef?: ModelDefinition;
  api: ModelApi;
  baseUrl: string;
  apiKey?: string;
}

/** Resolve a "provider/model-id" string to a concrete config lookup.
 *
 * Format:
 *   "my-relay/gpt-5"  → provider "my-relay", model "gpt-5"
 *   "gpt-5"           → search all providers for model id "gpt-5"
 */
export function resolveModelRef(ref: string, models: ModelsConfig): ResolvedModelRef {
  const slash = ref.indexOf("/");
  if (slash >= 0) {
    const providerName = ref.slice(0, slash).trim();
    const modelId = ref.slice(slash + 1).trim();
    const provider = models.providers[providerName];
    if (!provider) {
      throw new Error(`Unknown provider: "${providerName}". Available: ${Object.keys(models.providers).join(", ") || "(none)"}`);
    }
    const modelDef = provider.models.length > 0
      ? provider.models.find((m) => m.id === modelId)
      : undefined;
    // If provider has explicit models and this one isn't listed, warn but allow
    if (provider.models.length > 0 && !modelDef) {
      console.warn(`[config] Model "${modelId}" not declared in provider "${providerName}", proceeding anyway`);
    }
    return buildResolved(providerName, provider, modelId, modelDef);
  }

  // No slash: search all providers
  for (const [name, provider] of Object.entries(models.providers)) {
    const modelDef = provider.models.find((m) => m.id === ref);
    if (modelDef) return buildResolved(name, provider, ref, modelDef);
  }

  // Not found in any provider — try first provider with empty models list
  for (const [name, provider] of Object.entries(models.providers)) {
    if (provider.models.length === 0) {
      return buildResolved(name, provider, ref, undefined);
    }
  }

  throw new Error(
    `Cannot resolve model "${ref}". No provider declares this model. ` +
    `Use "provider/model-id" format or add it to a provider's models list.`,
  );
}

function buildResolved(
  providerName: string,
  provider: ProviderConfig,
  modelId: string,
  modelDef?: ModelDefinition,
): ResolvedModelRef {
  const api = modelDef?.api ?? provider.api ?? "openai";
  return {
    providerName,
    providerConfig: provider,
    modelId,
    modelDef,
    api,
    baseUrl: provider.baseUrl ?? DEFAULT_BASE_URLS[api],
    apiKey: provider.apiKey,
  };
}

/** Create a ModelAdapter from a resolved provider config. */
export function createAdapterFromProvider(resolved: ResolvedModelRef): ModelAdapter {
  const { api, baseUrl, apiKey } = resolved;

  switch (api) {
    case "anthropic":
      return new AnthropicAdapter(apiKey ?? "", baseUrl);
    case "openai":
    case "ollama":
    default:
      // ollama 也兼容 OpenAI 协议
      return new OpenAIAdapter(apiKey ?? "", baseUrl);
  }
}

/** Get the primary model string from agent config (handles string | { primary } formats). */
export function getPrimaryModel(model: string | { primary: string; fallbacks?: string[] }): string {
  if (typeof model === "string") return model;
  return model.primary;
}

/** Get fallback model strings from agent config. */
export function getFallbackModels(model: string | { primary: string; fallbacks?: string[] }): string[] {
  if (typeof model === "string") return [];
  return model.fallbacks ?? [];
}
