/** Model types — pricing, metadata, and usage. */

/** Pricing entry for a specific model. */
export interface PricingEntry {
  /** Input tokens cost per million tokens (USD) */
  inputCostPerMillion: number;
  /** Output tokens cost per million tokens (USD) */
  outputCostPerMillion: number;
  /** Cache read cost per million tokens (USD), 0 if unsupported */
  cacheReadCostPerMillion: number;
  /** Cache write cost per million tokens (USD), 0 if unsupported */
  cacheWriteCostPerMillion: number;
  /** Fixed cost per request (USD), 0 if none */
  requestCost: number;
}

/** Model capabilities and limits. */
export interface ModelCapabilities {
  /** Maximum context length in tokens */
  contextLength: number;
  /** Maximum output tokens */
  maxOutputTokens: number;
  /** Supports tool/function calling */
  supportsToolUse: boolean;
  /** Supports streaming */
  supportsStreaming: boolean;
  /** Supports vision/image input */
  supportsVision: boolean;
  /** Supports prompt caching */
  supportsCaching: boolean;
  /** Supports extended thinking (Anthropic) */
  supportsThinking: boolean;
}

/** Token usage from an API response. */
export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** Cost calculation result. */
export interface CostResult {
  /** Total estimated cost in USD */
  totalCostUsd: number;
  /** Input cost */
  inputCostUsd: number;
  /** Output cost */
  outputCostUsd: number;
  /** Cache read cost */
  cacheReadCostUsd: number;
  /** Cache write cost */
  cacheWriteCostUsd: number;
  /** Request cost */
  requestCostUsd: number;
  /** Status of this estimate */
  status: CostStatus;
  /** Source of pricing data */
  source: CostSource;
}

export type CostStatus = "actual" | "estimated" | "included" | "unknown";
export type CostSource =
  | "official_docs"
  | "api_response"
  | "subscription"
  | "custom"
  | "unknown";

/** Provider identity. */
export type Provider =
  | "openai"
  | "anthropic"
  | "google"
  | "deepseek"
  | "openrouter"
  | "mistral"
  | "local"
  | "unknown";
