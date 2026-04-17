/** Smart model routing — tier-based resolution with LRU cache.
 *
 * Inspired by OpenClaw's 8-tier routing system, simplified with LRU caching.
 */

import type { Tier, RoutingRule, ResolvedModel, RoutingConfig } from "./types.js";

const DEFAULT_ROUTING_CONFIG: RoutingConfig = {
  defaultTier: 4,
  cacheMaxEntries: 100,
  cacheTtlSeconds: 300,
};

/** Built-in routing rules for common models. */
const DEFAULT_RULES: RoutingRule[] = [
  { pattern: "claude-opus", tier: 1, provider: "anthropic", maxTokens: 32000, costPerInput1M: 15, costPerOutput1M: 75 },
  { pattern: "claude-sonnet", tier: 2, provider: "anthropic", maxTokens: 16000, costPerInput1M: 3, costPerOutput1M: 15 },
  { pattern: "claude-haiku", tier: 3, provider: "anthropic", maxTokens: 8000, costPerInput1M: 0.25, costPerOutput1M: 1.25 },
  { pattern: "gpt-4o", tier: 2, provider: "openai", maxTokens: 16000, costPerInput1M: 2.5, costPerOutput1M: 10 },
  { pattern: "gpt-4-turbo", tier: 2, provider: "openai", maxTokens: 16000, costPerInput1M: 10, costPerOutput1M: 30 },
  { pattern: "gpt-4.", tier: 1, provider: "openai", maxTokens: 8000, costPerInput1M: 30, costPerOutput1M: 60 },
  { pattern: "gpt-3.5", tier: 5, provider: "openai", maxTokens: 4000, costPerInput1M: 0.5, costPerOutput1M: 1.5 },
  { pattern: "o1-pro", tier: 1, provider: "openai", maxTokens: 32000, costPerInput1M: 150, costPerOutput1M: 600 },
  { pattern: "o1", tier: 2, provider: "openai", maxTokens: 16000, costPerInput1M: 15, costPerOutput1M: 60 },
  { pattern: "o3", tier: 2, provider: "openai", maxTokens: 16000, costPerInput1M: 10, costPerOutput1M: 40 },
  { pattern: "gemini-ultra", tier: 2, provider: "google", maxTokens: 16000, costPerInput1M: 7, costPerOutput1M: 21 },
  { pattern: "gemini-pro", tier: 4, provider: "google", maxTokens: 8000, costPerInput1M: 1.25, costPerOutput1M: 5 },
  { pattern: "gemini-flash", tier: 6, provider: "google", maxTokens: 4000, costPerInput1M: 0.075, costPerOutput1M: 0.3 },
  { pattern: "llama", tier: 7, provider: "local", maxTokens: 4000, costPerInput1M: 0, costPerOutput1M: 0 },
  { pattern: "mistral-large", tier: 3, provider: "mistral", maxTokens: 8000, costPerInput1M: 4, costPerOutput1M: 12 },
  { pattern: "mistral", tier: 5, provider: "mistral", maxTokens: 4000, costPerInput1M: 0.25, costPerOutput1M: 0.25 },
  { pattern: "deepseek", tier: 5, provider: "deepseek", maxTokens: 8000, costPerInput1M: 0.14, costPerOutput1M: 0.28 },
  { pattern: "qwen", tier: 6, provider: "alibaba", maxTokens: 4000, costPerInput1M: 0.5, costPerOutput1M: 1.5 },
];

interface CacheEntry {
  resolved: ResolvedModel;
  expiresAt: number;
}

export class ModelRouter {
  private rules: RoutingRule[];
  private config: RoutingConfig;
  private cache: Map<string, CacheEntry> = new Map();

  constructor(rules?: RoutingRule[], config?: Partial<RoutingConfig>) {
    this.rules = rules ?? [...DEFAULT_RULES];
    this.config = { ...DEFAULT_ROUTING_CONFIG, ...config };
  }

  /** Resolve a model name to a routing decision. */
  resolve(model: string): ResolvedModel {
    // Check cache first
    const cached = this.cache.get(model);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.resolved, fromCache: true };
    }

    const lower = model.toLowerCase();

    // Find matching rule (first match wins)
    let matchedRule: RoutingRule | undefined;
    for (const rule of this.rules) {
      if (lower.includes(rule.pattern.toLowerCase())) {
        matchedRule = rule;
        break;
      }
    }

    const resolved: ResolvedModel = {
      requested: model,
      model: matchedRule ? model : model,
      provider: matchedRule?.provider ?? "unknown",
      tier: matchedRule?.tier ?? this.config.defaultTier,
      maxTokens: matchedRule?.maxTokens ?? 4000,
      fromCache: false,
    };

    // Store in cache
    this.addToCache(model, resolved);

    return resolved;
  }

  /** Resolve and select the cheapest model for a given tier or lower. */
  resolveCheapest(model: string, maxTier?: Tier): ResolvedModel {
    const base = this.resolve(model);

    if (!maxTier || base.tier <= maxTier) {
      return base;
    }

    // Find cheapest model at or below maxTier
    const candidates = this.rules
      .filter((r) => r.tier <= maxTier)
      .sort((a, b) => a.costPerInput1M - b.costPerInput1M);

    if (candidates.length === 0) return base;

    const cheapest = candidates[0]!;
    return {
      requested: model,
      model: cheapest.pattern,
      provider: cheapest.provider,
      tier: cheapest.tier,
      maxTokens: cheapest.maxTokens,
      fromCache: false,
    };
  }

  /** Add or update a routing rule. */
  addRule(rule: RoutingRule): void {
    const idx = this.rules.findIndex((r) => r.pattern === rule.pattern);
    if (idx >= 0) {
      this.rules[idx] = rule;
    } else {
      this.rules.push(rule);
    }
    this.cache.clear();
  }

  /** Remove a routing rule by pattern. */
  removeRule(pattern: string): boolean {
    const idx = this.rules.findIndex((r) => r.pattern === pattern);
    if (idx < 0) return false;
    this.rules.splice(idx, 1);
    this.cache.clear();
    return true;
  }

  /** Get all routing rules. */
  getRules(): RoutingRule[] {
    return [...this.rules];
  }

  /** Clear the resolution cache. */
  clearCache(): void {
    this.cache.clear();
  }

  /** Get cache stats. */
  getCacheStats(): { size: number; maxSize: number; hitRate: number } {
    return {
      size: this.cache.size,
      maxSize: this.config.cacheMaxEntries,
      hitRate: 0, // Simplified — real impl would track hits/misses
    };
  }

  private addToCache(model: string, resolved: ResolvedModel): void {
    // Evict oldest entry if at capacity
    if (this.cache.size >= this.config.cacheMaxEntries) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) this.cache.delete(firstKey);
    }

    this.cache.set(model, {
      resolved,
      expiresAt: Date.now() + this.config.cacheTtlSeconds * 1000,
    });
  }
}
