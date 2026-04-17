import { describe, it, expect } from "vitest";
import {
  resolveModelRef,
  createAdapterFromProvider,
  getPrimaryModel,
  getFallbackModels,
} from "../../src/config/resolver.js";
import type { ModelsConfig } from "../../src/config/types.js";
import { OpenAIAdapter } from "../../src/agent/adapters/openai.js";
import { AnthropicAdapter } from "../../src/agent/adapters/anthropic.js";

const TEST_MODELS: ModelsConfig = {
  providers: {
    "my-relay": {
      baseUrl: "http://localhost:3000/v1",
      apiKey: "sk-test",
      api: "openai",
      models: [
        { id: "gpt-5", name: "GPT-5" },
        { id: "gpt-5.1", name: "GPT-5.1" },
      ],
    },
    "anthropic": {
      apiKey: "sk-ant-test",
      api: "anthropic",
      models: [
        { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6" },
      ],
    },
    "local": {
      baseUrl: "http://localhost:11434",
      api: "ollama",
      models: [],  // empty = any model
    },
  },
};

describe("Model Resolver", () => {
  it("resolves 'provider/model-id' format", () => {
    const resolved = resolveModelRef("my-relay/gpt-5", TEST_MODELS);
    expect(resolved.providerName).toBe("my-relay");
    expect(resolved.modelId).toBe("gpt-5");
    expect(resolved.api).toBe("openai");
    expect(resolved.baseUrl).toBe("http://localhost:3000/v1");
  });

  it("resolves model-id without provider by searching all providers", () => {
    const resolved = resolveModelRef("claude-sonnet-4-6", TEST_MODELS);
    expect(resolved.providerName).toBe("anthropic");
    expect(resolved.modelId).toBe("claude-sonnet-4-6");
    expect(resolved.api).toBe("anthropic");
  });

  it("falls back to first provider with empty models when model not found", () => {
    const resolved = resolveModelRef("llama3", TEST_MODELS);
    expect(resolved.providerName).toBe("local");
    expect(resolved.modelId).toBe("llama3");
    expect(resolved.api).toBe("ollama");
  });

  it("throws for unknown provider", () => {
    expect(() => resolveModelRef("unknown/model", TEST_MODELS)).toThrow("Unknown provider");
  });

  it("throws for unresolvable model with no empty providers", () => {
    const models: ModelsConfig = {
      providers: {
        "openai": {
          apiKey: "sk-test",
          api: "openai",
          models: [{ id: "gpt-4o", name: "GPT-4o" }],
        },
      },
    };
    expect(() => resolveModelRef("nonexistent", models)).toThrow("Cannot resolve model");
  });

  it("respects model-level api override", () => {
    const models: ModelsConfig = {
      providers: {
        "custom": {
          baseUrl: "http://custom.api/v1",
          apiKey: "key",
          api: "openai",
          models: [
            { id: "special", name: "Special", api: "anthropic" },
          ],
        },
      },
    };
    const resolved = resolveModelRef("custom/special", models);
    expect(resolved.api).toBe("anthropic");
  });

  it("provides default baseUrl for anthropic when not specified", () => {
    const resolved = resolveModelRef("anthropic/claude-sonnet-4-6", TEST_MODELS);
    expect(resolved.baseUrl).toBe("https://api.anthropic.com");
  });
});

describe("createAdapterFromProvider", () => {
  it("creates OpenAI adapter for openai api", () => {
    const resolved = resolveModelRef("my-relay/gpt-5", TEST_MODELS);
    const adapter = createAdapterFromProvider(resolved);
    expect(adapter).toBeInstanceOf(OpenAIAdapter);
  });

  it("creates Anthropic adapter for anthropic api", () => {
    const resolved = resolveModelRef("anthropic/claude-sonnet-4-6", TEST_MODELS);
    const adapter = createAdapterFromProvider(resolved);
    expect(adapter).toBeInstanceOf(AnthropicAdapter);
  });

  it("creates OpenAI adapter for ollama api (compatible)", () => {
    const resolved = resolveModelRef("local/llama3", TEST_MODELS);
    const adapter = createAdapterFromProvider(resolved);
    expect(adapter).toBeInstanceOf(OpenAIAdapter);
  });
});

describe("getPrimaryModel / getFallbackModels", () => {
  it("extracts primary from string model", () => {
    expect(getPrimaryModel("openai/gpt-4o")).toBe("openai/gpt-4o");
  });

  it("extracts primary from object model", () => {
    expect(getPrimaryModel({ primary: "openai/gpt-4o", fallbacks: ["anthropic/claude-sonnet-4-6"] }))
      .toBe("openai/gpt-4o");
  });

  it("returns empty array for string model fallbacks", () => {
    expect(getFallbackModels("openai/gpt-4o")).toEqual([]);
  });

  it("extracts fallbacks from object model", () => {
    expect(getFallbackModels({ primary: "openai/gpt-4o", fallbacks: ["anthropic/claude-sonnet-4-6"] }))
      .toEqual(["anthropic/claude-sonnet-4-6"]);
  });

  it("returns empty array when fallbacks not specified", () => {
    expect(getFallbackModels({ primary: "openai/gpt-4o" })).toEqual([]);
  });
});
