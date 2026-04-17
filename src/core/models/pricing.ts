/** Usage pricing — cost estimation for API calls.
 *
 * Ported from Hermes usage_pricing.py.
 * Uses static pricing table sourced from official provider docs.
 */

import type { PricingEntry, Usage, CostResult, CostSource, CostStatus } from "./types.js";

// ── Official pricing table (USD per million tokens) ──

const PRICING_TABLE: Record<string, PricingEntry> = {
  // Claude 4
  "anthropic/claude-opus-4": { inputCostPerMillion: 15, outputCostPerMillion: 75, cacheReadCostPerMillion: 1.5, cacheWriteCostPerMillion: 18.75, requestCost: 0 },
  "anthropic/claude-sonnet-4": { inputCostPerMillion: 3, outputCostPerMillion: 15, cacheReadCostPerMillion: 0.3, cacheWriteCostPerMillion: 3.75, requestCost: 0 },
  // Claude 3.5
  "anthropic/claude-3.5-sonnet": { inputCostPerMillion: 3, outputCostPerMillion: 15, cacheReadCostPerMillion: 0.3, cacheWriteCostPerMillion: 3.75, requestCost: 0 },
  "anthropic/claude-3.5-haiku": { inputCostPerMillion: 0.8, outputCostPerMillion: 4, cacheReadCostPerMillion: 0.08, cacheWriteCostPerMillion: 1, requestCost: 0 },
  // Claude 3
  "anthropic/claude-3-opus": { inputCostPerMillion: 15, outputCostPerMillion: 75, cacheReadCostPerMillion: 1.5, cacheWriteCostPerMillion: 18.75, requestCost: 0 },
  "anthropic/claude-3-sonnet": { inputCostPerMillion: 3, outputCostPerMillion: 15, cacheReadCostPerMillion: 0.3, cacheWriteCostPerMillion: 3.75, requestCost: 0 },
  "anthropic/claude-3-haiku": { inputCostPerMillion: 0.25, outputCostPerMillion: 1.25, cacheReadCostPerMillion: 0.03, cacheWriteCostPerMillion: 0.3, requestCost: 0 },
  // GPT-4.1
  "openai/gpt-4.1": { inputCostPerMillion: 2, outputCostPerMillion: 8, cacheReadCostPerMillion: 0.5, cacheWriteCostPerMillion: 2, requestCost: 0 },
  "openai/gpt-4.1-mini": { inputCostPerMillion: 0.4, outputCostPerMillion: 1.6, cacheReadCostPerMillion: 0.1, cacheWriteCostPerMillion: 0.4, requestCost: 0 },
  "openai/gpt-4.1-nano": { inputCostPerMillion: 0.1, outputCostPerMillion: 0.4, cacheReadCostPerMillion: 0.025, cacheWriteCostPerMillion: 0.1, requestCost: 0 },
  // GPT-4o
  "openai/gpt-4o": { inputCostPerMillion: 2.5, outputCostPerMillion: 10, cacheReadCostPerMillion: 1.25, cacheWriteCostPerMillion: 2.5, requestCost: 0 },
  "openai/gpt-4o-mini": { inputCostPerMillion: 0.15, outputCostPerMillion: 0.6, cacheReadCostPerMillion: 0.075, cacheWriteCostPerMillion: 0.15, requestCost: 0 },
  // o3/o4
  "openai/o3": { inputCostPerMillion: 2, outputCostPerMillion: 8, cacheReadCostPerMillion: 0.5, cacheWriteCostPerMillion: 2, requestCost: 0 },
  "openai/o3-mini": { inputCostPerMillion: 1.1, outputCostPerMillion: 4.4, cacheReadCostPerMillion: 0.55, cacheWriteCostPerMillion: 1.1, requestCost: 0 },
  "openai/o4-mini": { inputCostPerMillion: 1.1, outputCostPerMillion: 4.4, cacheReadCostPerMillion: 0.275, cacheWriteCostPerMillion: 1.1, requestCost: 0 },
  // DeepSeek
  "deepseek/deepseek-chat": { inputCostPerMillion: 0.27, outputCostPerMillion: 1.1, cacheReadCostPerMillion: 0.07, cacheWriteCostPerMillion: 0.27, requestCost: 0 },
  "deepseek/deepseek-reasoner": { inputCostPerMillion: 0.55, outputCostPerMillion: 2.19, cacheReadCostPerMillion: 0.14, cacheWriteCostPerMillion: 0.55, requestCost: 0 },
  // Gemini
  "google/gemini-2.5-pro": { inputCostPerMillion: 1.25, outputCostPerMillion: 10, cacheReadCostPerMillion: 0.31, cacheWriteCostPerMillion: 1.25, requestCost: 0 },
  "google/gemini-2.5-flash": { inputCostPerMillion: 0.15, outputCostPerMillion: 3.5, cacheReadCostPerMillion: 0.04, cacheWriteCostPerMillion: 0.15, requestCost: 0 },
  "google/gemini-2.0-flash": { inputCostPerMillion: 0.1, outputCostPerMillion: 0.4, cacheReadCostPerMillion: 0.025, cacheWriteCostPerMillion: 0.1, requestCost: 0 },
};

// ── Provider prefix mapping for model ID normalization ──

const MODEL_PREFIXES: Array<{ prefix: string; provider: string }> = [
  { prefix: "claude-", provider: "anthropic" },
  { prefix: "gpt-", provider: "openai" },
  { prefix: "o3", provider: "openai" },
  { prefix: "o4", provider: "openai" },
  { prefix: "gemini-", provider: "google" },
  { prefix: "deepseek-", provider: "deepseek" },
  { prefix: "mistral-", provider: "mistral" },
];

function normalizeModelId(model: string, provider?: string): string {
  const lower = model.toLowerCase();

  // If provider given, try direct lookup
  if (provider) {
    const key = `${provider}/${lower}`;
    if (PRICING_TABLE[key]) return key;
  }

  // Try prefix matching
  for (const { prefix, provider: prov } of MODEL_PREFIXES) {
    if (lower.startsWith(prefix)) {
      const key = `${prov}/${lower}`;
      if (PRICING_TABLE[key]) return key;
    }
  }

  // Substring matching: check if model name contains a known key (longest first)
  const keys = Object.keys(PRICING_TABLE).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    // Strip provider prefix for matching
    const modelPart = key.split("/")[1] ?? key;
    if (lower.includes(modelPart)) return key;
  }

  return "";
}

// ── Normalize usage across providers ──

/** Normalize token usage from different API response shapes. */
export function normalizeUsage(raw: Record<string, unknown>): Usage {
  // OpenAI Chat Completions shape
  if (typeof raw.prompt_tokens === "number") {
    let inputTokens = raw.prompt_tokens as number;
    const details = raw.prompt_tokens_details as Record<string, number> | undefined;
    let cacheReadTokens = 0;

    if (details?.cached_tokens) {
      cacheReadTokens = details.cached_tokens;
      inputTokens -= cacheReadTokens;
    }

    return {
      inputTokens,
      outputTokens: (raw.completion_tokens as number) ?? 0,
      cacheReadTokens,
      cacheWriteTokens: 0,
    };
  }

  // Anthropic shape
  if (typeof raw.input_tokens === "number") {
    return {
      inputTokens: raw.input_tokens as number,
      outputTokens: (raw.output_tokens as number) ?? 0,
      cacheReadTokens: (raw.cache_read_input_tokens as number) ?? 0,
      cacheWriteTokens: (raw.cache_creation_input_tokens as number) ?? 0,
    };
  }

  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
}

// ── Cost estimation ──

/** Estimate cost for a single API call. */
export function estimateUsageCost(
  usage: Usage,
  model: string,
  provider?: string,
): CostResult {
  const key = normalizeModelId(model, provider);
  const pricing = key ? PRICING_TABLE[key] : undefined;

  if (!pricing) {
    return {
      totalCostUsd: 0,
      inputCostUsd: 0,
      outputCostUsd: 0,
      cacheReadCostUsd: 0,
      cacheWriteCostUsd: 0,
      requestCostUsd: 0,
      status: "unknown",
      source: "unknown",
    };
  }

  const inputCostUsd = (usage.inputTokens * pricing.inputCostPerMillion) / 1_000_000;
  const outputCostUsd = (usage.outputTokens * pricing.outputCostPerMillion) / 1_000_000;
  const cacheReadCostUsd = (usage.cacheReadTokens * pricing.cacheReadCostPerMillion) / 1_000_000;
  const cacheWriteCostUsd = (usage.cacheWriteTokens * pricing.cacheWriteCostPerMillion) / 1_000_000;
  const requestCostUsd = pricing.requestCost;

  const totalCostUsd = inputCostUsd + outputCostUsd + cacheReadCostUsd + cacheWriteCostUsd + requestCostUsd;

  return {
    totalCostUsd,
    inputCostUsd,
    outputCostUsd,
    cacheReadCostUsd,
    cacheWriteCostUsd,
    requestCostUsd,
    status: "estimated" as CostStatus,
    source: "official_docs" as CostSource,
  };
}

/** Get pricing entry for a model. Returns undefined if not found. */
export function getPricing(model: string, provider?: string): PricingEntry | undefined {
  const key = normalizeModelId(model, provider);
  return key ? PRICING_TABLE[key] : undefined;
}
