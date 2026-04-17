/** Routing types — tier-based model selection. */

export type Tier = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface RoutingRule {
  /** Pattern to match against model name (substring match) */
  pattern: string;
  /** Tier level (1 = highest priority, 8 = lowest) */
  tier: Tier;
  /** Provider name */
  provider: string;
  /** Maximum tokens for this tier */
  maxTokens: number;
  /** Cost per 1M input tokens (USD) */
  costPerInput1M: number;
  /** Cost per 1M output tokens (USD) */
  costPerOutput1M: number;
}

export interface ResolvedModel {
  /** Original model name requested */
  requested: string;
  /** Resolved model identifier */
  model: string;
  /** Provider */
  provider: string;
  /** Tier */
  tier: Tier;
  /** Max tokens */
  maxTokens: number;
  /** Whether this was resolved from cache */
  fromCache: boolean;
}

export interface RoutingConfig {
  /** Default tier when no rule matches */
  defaultTier: Tier;
  /** Cache max entries */
  cacheMaxEntries: number;
  /** Cache TTL in seconds */
  cacheTtlSeconds: number;
}
