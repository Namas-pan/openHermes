import { describe, it, expect } from "vitest";
import {
  getContextLength,
  getModelCapabilities,
  resolveProvider,
} from "../../../src/core/models/metadata.js";
import { estimateUsageCost, normalizeUsage, getPricing } from "../../../src/core/models/pricing.js";

describe("Model Metadata", () => {
  describe("getContextLength", () => {
    it("returns 200000 for Claude Opus 4", () => {
      expect(getContextLength("claude-opus-4-6")).toBe(200000);
    });

    it("returns 200000 for Claude Sonnet 4", () => {
      expect(getContextLength("claude-sonnet-4-20250514")).toBe(200000);
    });

    it("returns 128000 for GPT-4o", () => {
      expect(getContextLength("gpt-4o-2024-08-06")).toBe(128000);
    });

    it("returns 1047576 for GPT-4.1", () => {
      expect(getContextLength("gpt-4.1")).toBe(1047576);
    });

    it("returns 128000 as default for unknown models", () => {
      expect(getContextLength("some-random-model")).toBe(128000);
    });

    it("matches longest key first (gpt-4-turbo over gpt-4)", () => {
      expect(getContextLength("gpt-4-turbo")).toBe(128000);
    });

    it("returns 131072 for DeepSeek", () => {
      expect(getContextLength("deepseek-chat")).toBe(131072);
    });
  });

  describe("getModelCapabilities", () => {
    it("returns vision=true for Claude Opus 4", () => {
      const caps = getModelCapabilities("claude-opus-4-6");
      expect(caps.supportsVision).toBe(true);
      expect(caps.supportsThinking).toBe(true);
      expect(caps.supportsCaching).toBe(true);
    });

    it("returns vision=false for o3-mini", () => {
      const caps = getModelCapabilities("o3-mini");
      expect(caps.supportsVision).toBe(false);
    });

    it("returns correct maxOutputTokens for GPT-4.1", () => {
      const caps = getModelCapabilities("gpt-4.1");
      expect(caps.maxOutputTokens).toBe(32768);
    });

    it("provides sensible defaults for unknown models", () => {
      const caps = getModelCapabilities("unknown-model-xyz");
      expect(caps.supportsStreaming).toBe(true);
      expect(caps.supportsToolUse).toBe(true);
    });
  });

  describe("resolveProvider", () => {
    it("detects OpenAI from api.openai.com", () => {
      expect(resolveProvider("https://api.openai.com/v1")).toBe("openai");
    });

    it("detects Anthropic from api.anthropic.com", () => {
      expect(resolveProvider("https://api.anthropic.com/v1")).toBe("anthropic");
    });

    it("detects local from localhost", () => {
      expect(resolveProvider("http://localhost:11434/v1")).toBe("local");
    });

    it("returns unknown for unrecognized URLs", () => {
      expect(resolveProvider("https://custom-api.example.com/v1")).toBe("unknown");
    });
  });
});

describe("Usage Pricing", () => {
  describe("normalizeUsage", () => {
    it("normalizes OpenAI shape", () => {
      const usage = normalizeUsage({
        prompt_tokens: 1000,
        completion_tokens: 500,
        prompt_tokens_details: { cached_tokens: 200 },
      });
      expect(usage.inputTokens).toBe(800); // 1000 - 200
      expect(usage.outputTokens).toBe(500);
      expect(usage.cacheReadTokens).toBe(200);
    });

    it("normalizes Anthropic shape", () => {
      const usage = normalizeUsage({
        input_tokens: 1000,
        output_tokens: 500,
        cache_read_input_tokens: 300,
        cache_creation_input_tokens: 100,
      });
      expect(usage.inputTokens).toBe(1000);
      expect(usage.outputTokens).toBe(500);
      expect(usage.cacheReadTokens).toBe(300);
      expect(usage.cacheWriteTokens).toBe(100);
    });

    it("returns zeros for empty input", () => {
      const usage = normalizeUsage({});
      expect(usage.inputTokens).toBe(0);
      expect(usage.outputTokens).toBe(0);
    });
  });

  describe("estimateUsageCost", () => {
    it("estimates cost for Claude Sonnet 4", () => {
      const result = estimateUsageCost(
        { inputTokens: 1000000, outputTokens: 1000000, cacheReadTokens: 0, cacheWriteTokens: 0 },
        "claude-sonnet-4-6",
      );
      // Input: 1M * $3/M = $3, Output: 1M * $15/M = $15, Total = $18
      expect(result.totalCostUsd).toBeCloseTo(18, 1);
      expect(result.status).toBe("estimated");
      expect(result.source).toBe("official_docs");
    });

    it("includes cache costs", () => {
      const result = estimateUsageCost(
        { inputTokens: 0, outputTokens: 0, cacheReadTokens: 1000000, cacheWriteTokens: 1000000 },
        "claude-sonnet-4-6",
      );
      // Cache read: 1M * $0.3/M = $0.3, Cache write: 1M * $3.75/M = $3.75
      expect(result.cacheReadCostUsd).toBeCloseTo(0.3, 2);
      expect(result.cacheWriteCostUsd).toBeCloseTo(3.75, 2);
    });

    it("returns unknown for unrecognized model", () => {
      const result = estimateUsageCost(
        { inputTokens: 1000, outputTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 0 },
        "nonexistent-model",
      );
      expect(result.status).toBe("unknown");
      expect(result.totalCostUsd).toBe(0);
    });

    it("works with explicit provider", () => {
      const result = estimateUsageCost(
        { inputTokens: 1000000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
        "gpt-4o",
        "openai",
      );
      expect(result.totalCostUsd).toBeCloseTo(2.5, 1);
    });
  });

  describe("getPricing", () => {
    it("returns pricing for known model", () => {
      const pricing = getPricing("claude-3.5-sonnet", "anthropic");
      expect(pricing).toBeDefined();
      expect(pricing!.inputCostPerMillion).toBe(3);
    });

    it("returns undefined for unknown model", () => {
      expect(getPricing("random-model")).toBeUndefined();
    });
  });
});
