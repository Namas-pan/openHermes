/** Configuration loader — JSON5 + environment variable substitution. */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import JSON5 from "json5";
import { appConfigSchema } from "./schema.js";
import type { AppConfig, ProviderConfig } from "./types.js";

const DEFAULT_CONFIG_FILES = [
  "openhermes.json5",
  "openhermes.json",
  "config.json5",
  "config.json",
];

/** Replace ${VAR} and ${VAR:-default} patterns in a string. */
function substituteEnvVars(input: string): string {
  return input.replace(
    /\$\{(?<var>[A-Za-z_][A-Za-z0-9_]*)(?::-(?<default>[^}]*))?\}/g,
    (_match, varName: string, defaultVal?: string) => {
      const envVal = process.env[varName];
      if (envVal !== undefined && envVal !== "") return envVal;
      return defaultVal ?? "";
    },
  );
}

/** Recursively substitute env vars in all string values. */
function deepSubstitute(obj: unknown): unknown {
  if (typeof obj === "string") return substituteEnvVars(obj);
  if (Array.isArray(obj)) return obj.map(deepSubstitute);
  if (obj !== null && typeof obj === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(obj)) {
      result[key] = deepSubstitute(val);
    }
    return result;
  }
  return obj;
}

/** Migrate legacy credentials[] format to models.providers format. */
function migrateCredentials(raw: Record<string, unknown>): void {
  const credentials = raw.credentials as Array<Record<string, unknown>> | undefined;
  const models = raw.models as Record<string, unknown> | undefined;
  const providers = (models?.providers ?? {}) as Record<string, ProviderConfig>;

  if (!credentials || credentials.length === 0) return;

  // Only migrate if models.providers is empty
  if (Object.keys(providers).length > 0) return;

  for (const cred of credentials) {
    const providerName = (cred.provider as string) || "default";
    const provider: ProviderConfig = {
      baseUrl: cred.baseUrl as string | undefined,
      apiKey: cred.apiKey as string,
      api: "openai",
      models: [], // empty = accepts any model
    };
    providers[providerName] = provider;
  }

  if (!raw.models) raw.models = {};
  (raw.models as Record<string, unknown>).providers = providers;

  // Migrate agent.defaultModel to agent.model with provider prefix
  const agent = raw.agent as Record<string, unknown> | undefined;
  if (agent?.defaultModel && typeof agent.defaultModel === "string") {
    const defaultModel = agent.defaultModel as string;
    // Find which provider this model belongs to
    const firstProviderName = Object.keys(providers)[0];
    if (firstProviderName) {
      agent.model = `${firstProviderName}/${defaultModel}`;
    } else {
      agent.model = defaultModel;
    }
    delete agent.defaultModel;
  }

  console.log("[config] Migrated legacy credentials[] to models.providers format");
}

/** Find and load a config file from the given directory. */
export function loadConfigFile(dir?: string): Record<string, unknown> | null {
  const searchDir = dir ?? process.cwd();

  for (const filename of DEFAULT_CONFIG_FILES) {
    const filePath = resolve(searchDir, filename);
    if (existsSync(filePath)) {
      const raw = readFileSync(filePath, "utf-8");
      return JSON5.parse(raw);
    }
  }
  return null;
}

/** Load, merge, and validate configuration. */
export function loadConfig(opts?: {
  configFile?: string;
  overrides?: Partial<Record<string, unknown>>;
}): AppConfig {
  // 1. Load from file
  let raw: Record<string, unknown> = {};
  if (opts?.configFile) {
    const filePath = resolve(opts.configFile);
    if (existsSync(filePath)) {
      const rawText = readFileSync(filePath, "utf-8");
      raw = JSON5.parse(rawText);
    }
  } else {
    const fileConfig = loadConfigFile();
    if (fileConfig) raw = fileConfig;
  }

  // 2. Substitute environment variables
  raw = deepSubstitute(raw) as Record<string, unknown>;

  // 3. Migrate legacy format
  migrateCredentials(raw);

  // 4. Apply overrides (e.g., from CLI flags)
  if (opts?.overrides) {
    raw = { ...raw, ...opts.overrides };
  }

  // 5. Validate with Zod
  return appConfigSchema.parse(raw);
}

/** Generate a default config file content. */
export function generateDefaultConfig(): string {
  return `{
  // ── 网关 ──
  gateway: {
    port: 8787,
    host: "127.0.0.1",
    // serviceToken: "\${HERMES_TOKEN}",
    // webhookSecret: "\${WEBHOOK_SECRET}",
  },

  // ── 模型提供商 ──
  // 取消注释并填入你的 API Key：
  models: {
    providers: {
      // "openai": {
      //   apiKey: "\${OPENAI_API_KEY}",
      //   api: "openai",
      //   models: [
      //     { id: "gpt-4o", name: "GPT-4o" },
      //     { id: "gpt-4o-mini", name: "GPT-4o Mini" },
      //   ],
      // },
      // "anthropic": {
      //   apiKey: "\${ANTHROPIC_API_KEY}",
      //   api: "anthropic",
      //   models: [
      //     { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6" },
      //   ],
      // },
      // "my-relay": {
      //   baseUrl: "http://localhost:3000/v1",
      //   apiKey: "sk-your-key",
      //   api: "openai",
      //   models: [],   // 空数组 = 支持任意模型
      // },
    },
  },

  // ── Agent ──
  agent: {
    // model: "openai/gpt-4o",   // 或使用对象格式：
    // model: {
    //   primary: "openai/gpt-4o",
    //   fallbacks: ["anthropic/claude-sonnet-4-6"],
    // },
    systemPrompt: "You are a helpful AI assistant.",
    maxTurns: 50,
    maxTokens: 4096,
    temperature: 0.7,
    retry: {
      maxRetries: 2,
      backoffMs: 500,
      backoffMaxMs: 10000,
      jitter: true,
    },
  },

  // ── 会话 ──
  session: {},

  // ── 日志 ──
  logLevel: "info",

  // ── 语音（可选） ──
  // voice: {
  //   sttProvider: "openai",
  //   ttsProvider: "openai",
  //   openaiApiKey: "\${OPENAI_API_KEY}",
  //   language: "zh",
  //   voiceId: "alloy",
  // },

  // ── 扩展和技能 ──
  pluginsDir: "./plugins",
  extensionsDir: "./extensions",
  skillsDir: "./skills",
}`;
}
