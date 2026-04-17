import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { loadConfig, loadConfigFile, generateDefaultConfig } from "../../src/config/loader.js";
import JSON5 from "json5";
import { appConfigSchema } from "../../src/config/schema.js";

const TMP_DIR = resolve("tests/config/_tmp");

describe("Config Loader", () => {
  beforeEach(() => {
    if (!existsSync(TMP_DIR)) mkdirSync(TMP_DIR, { recursive: true });
  });

  afterEach(() => {
    rmSync(TMP_DIR, { recursive: true, force: true });
  });

  it("loads defaults when no config file exists", () => {
    const config = loadConfig({ configFile: resolve(TMP_DIR, "nonexistent.json5") });
    expect(config.gateway.port).toBe(8787);
    expect(config.gateway.host).toBe("127.0.0.1");
    expect(config.agent.model).toBe("openai/gpt-4o");
    expect(config.agent.maxTurns).toBe(50);
    expect(config.logLevel).toBe("info");
  });

  it("loads a JSON5 config file", () => {
    const configPath = resolve(TMP_DIR, "test.json5");
    writeFileSync(
      configPath,
      `{
      // JSON5 comment
      gateway: { port: 9090, host: "0.0.0.0" },
      agent: { model: "openai/gpt-4o" },
    }`,
    );

    const config = loadConfig({ configFile: configPath });
    expect(config.gateway.port).toBe(9090);
    expect(config.gateway.host).toBe("0.0.0.0");
    expect(config.agent.model).toBe("openai/gpt-4o");
  });

  it("loads agent model as primary+fallbacks object", () => {
    const configPath = resolve(TMP_DIR, "test-fallback.json5");
    writeFileSync(
      configPath,
      `{
      models: {
        providers: {
          "openai": {
            apiKey: "sk-test",
            api: "openai",
            models: [{ id: "gpt-4o", name: "GPT-4o" }],
          },
          "anthropic": {
            apiKey: "sk-test-2",
            api: "anthropic",
            models: [{ id: "claude-sonnet-4-6", name: "Sonnet" }],
          },
        },
      },
      agent: {
        model: {
          primary: "openai/gpt-4o",
          fallbacks: ["anthropic/claude-sonnet-4-6"],
        },
      },
    }`,
    );

    const config = loadConfig({ configFile: configPath });
    const model = config.agent.model;
    expect(typeof model).toBe("object");
    expect(model).toHaveProperty("primary", "openai/gpt-4o");
    expect(model).toHaveProperty("fallbacks");
  });

  it("migrates legacy credentials[] to models.providers", () => {
    const configPath = resolve(TMP_DIR, "legacy.json5");
    writeFileSync(
      configPath,
      `{
      credentials: [
        { provider: "my-relay", apiKey: "sk-test-123", baseUrl: "http://localhost:3000/v1" },
      ],
      agent: { defaultModel: "gpt-5" },
    }`,
    );

    const config = loadConfig({ configFile: configPath });
    // Should have migrated to models.providers
    expect(config.models.providers).toHaveProperty("my-relay");
    expect(config.models.providers["my-relay"]!.baseUrl).toBe("http://localhost:3000/v1");
    expect(config.models.providers["my-relay"]!.apiKey).toBe("sk-test-123");
    // model should be "my-relay/gpt-5" after migration
    expect(config.agent.model).toBe("my-relay/gpt-5");
  });

  it("loads models.providers directly", () => {
    const configPath = resolve(TMP_DIR, "providers.json5");
    writeFileSync(
      configPath,
      `{
      models: {
        providers: {
          "my-relay": {
            baseUrl: "http://47.77.177.197:3000/v1",
            apiKey: "sk-xxx",
            api: "openai",
            models: [
              { id: "gpt-5", name: "GPT-5" },
              { id: "gpt-5.1", name: "GPT-5.1" },
            ],
          },
        },
      },
    }`,
    );

    const config = loadConfig({ configFile: configPath });
    expect(config.models.providers).toHaveProperty("my-relay");
    expect(config.models.providers["my-relay"]!.models).toHaveLength(2);
    expect(config.models.providers["my-relay"]!.models[0]!.id).toBe("gpt-5");
  });

  it("substitutes environment variables", () => {
    process.env._TEST_API_KEY = "sk-secret-key";
    const configPath = resolve(TMP_DIR, "env.json5");
    writeFileSync(
      configPath,
      `{
      models: {
        providers: {
          "openai": {
            apiKey: "\${_TEST_API_KEY}",
            api: "openai",
            models: [{ id: "gpt-4o", name: "GPT-4o" }],
          },
        },
      },
    }`,
    );

    const config = loadConfig({ configFile: configPath });
    expect(config.models.providers["openai"]!.apiKey).toBe("sk-secret-key");
    delete process.env._TEST_API_KEY;
  });

  it("uses default value when env var is missing", () => {
    const configPath = resolve(TMP_DIR, "env-default.json5");
    writeFileSync(
      configPath,
      `{
      models: {
        providers: {
          "openai": {
            apiKey: "\${_MISSING_VAR:-fallback-key}",
            models: [],
          },
        },
      },
    }`,
    );

    const config = loadConfig({ configFile: configPath });
    expect(config.models.providers["openai"]!.apiKey).toBe("fallback-key");
  });

  it("validates config with Zod and rejects invalid values", () => {
    expect(() => {
      appConfigSchema.parse({
        gateway: { port: "not-a-number" },
      });
    }).toThrow();
  });

  it("rejects invalid port numbers", () => {
    expect(() => {
      appConfigSchema.parse({
        gateway: { port: 99999 },
      });
    }).toThrow();
  });

  it("rejects invalid temperature", () => {
    expect(() => {
      appConfigSchema.parse({
        agent: { temperature: 5.0 },
      });
    }).toThrow();
  });

  it("generates valid default config", () => {
    const content = generateDefaultConfig();
    expect(content).toContain("gateway");
    expect(content).toContain("agent");
    expect(content).toContain("models");

    // Should be parseable as JSON5
    const parsed = JSON5.parse(content);
    expect(parsed.gateway.port).toBe(8787);
  });

  it("applies CLI overrides", () => {
    const config = loadConfig({
      overrides: {
        gateway: { port: 4000, host: "0.0.0.0" },
      },
    });
    expect(config.gateway.port).toBe(4000);
    expect(config.gateway.host).toBe("0.0.0.0");
  });

  it("returns null when no config file found in empty directory", () => {
    const result = loadConfigFile(TMP_DIR);
    expect(result).toBeNull();
  });
});
