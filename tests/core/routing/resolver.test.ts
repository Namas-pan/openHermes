import { describe, it, expect, beforeEach } from "vitest";
import { ModelRouter } from "../../../src/core/routing/resolver.js";

describe("ModelRouter", () => {
  let router: ModelRouter;

  beforeEach(() => {
    router = new ModelRouter();
  });

  it("resolves Claude Sonnet", () => {
    const result = router.resolve("claude-sonnet-4-6");
    expect(result.provider).toBe("anthropic");
    expect(result.tier).toBe(2);
    expect(result.fromCache).toBe(false);
  });

  it("resolves Claude Opus", () => {
    const result = router.resolve("claude-opus-4-6");
    expect(result.provider).toBe("anthropic");
    expect(result.tier).toBe(1);
  });

  it("resolves GPT-4o", () => {
    const result = router.resolve("gpt-4o");
    expect(result.provider).toBe("openai");
    expect(result.tier).toBe(2);
  });

  it("resolves GPT-3.5", () => {
    const result = router.resolve("gpt-3.5-turbo");
    expect(result.provider).toBe("openai");
    expect(result.tier).toBe(5);
  });

  it("resolves Gemini Flash", () => {
    const result = router.resolve("gemini-flash-2.0");
    expect(result.provider).toBe("google");
    expect(result.tier).toBe(6);
  });

  it("resolves Llama models as local", () => {
    const result = router.resolve("llama-3.1-70b");
    expect(result.provider).toBe("local");
    expect(result.tier).toBe(7);
    expect(result.maxTokens).toBe(4000);
  });

  it("returns default tier for unknown models", () => {
    const result = router.resolve("unknown-model-xyz");
    expect(result.provider).toBe("unknown");
    expect(result.tier).toBe(4); // default
  });

  it("caches resolved models", () => {
    const first = router.resolve("gpt-4o");
    const second = router.resolve("gpt-4o");
    expect(second.fromCache).toBe(true);
    expect(first.model).toBe(second.model);
  });

  it("resolves cheapest model within tier", () => {
    const result = router.resolveCheapest("claude-opus-4-6", 6);
    // Should find a model at tier <= 6 that's cheaper than opus
    expect(result.tier).toBeLessThanOrEqual(6);
    expect(result.provider).not.toBe("unknown");
  });

  it("returns original when already within tier", () => {
    const result = router.resolveCheapest("gpt-3.5-turbo", 8);
    expect(result.tier).toBe(5);
    expect(result.fromCache).toBe(false);
  });

  it("adds custom routing rule", () => {
    router.addRule({
      pattern: "custom-llm",
      tier: 3,
      provider: "custom",
      maxTokens: 8000,
      costPerInput1M: 1,
      costPerOutput1M: 2,
    });

    const result = router.resolve("custom-llm-v2");
    expect(result.provider).toBe("custom");
    expect(result.tier).toBe(3);
  });

  it("removes routing rule", () => {
    expect(router.removeRule("llama")).toBe(true);
    const result = router.resolve("llama-3");
    expect(result.provider).toBe("unknown");
    expect(router.removeRule("nonexistent")).toBe(false);
  });

  it("lists all rules", () => {
    const rules = router.getRules();
    expect(rules.length).toBeGreaterThan(10);
  });

  it("clears cache", () => {
    router.resolve("gpt-4o");
    router.clearCache();
    const stats = router.getCacheStats();
    expect(stats.size).toBe(0);
  });

  it("respects cache max entries", () => {
    const smallRouter = new ModelRouter(undefined, { cacheMaxEntries: 2 });
    smallRouter.resolve("gpt-4o");
    smallRouter.resolve("claude-sonnet-4-6");
    smallRouter.resolve("gpt-3.5-turbo"); // Should evict first entry

    const stats = smallRouter.getCacheStats();
    expect(stats.size).toBe(2);
  });

  it("case-insensitive matching", () => {
    const result = router.resolve("Claude-Sonnet-4-6");
    expect(result.provider).toBe("anthropic");
  });
});
