/** Zod schemas for configuration validation. */

import { z } from "zod";

// ── 网关 ──

export const gatewaySchema = z.object({
  port: z.number().int().min(1).max(65535).default(8787),
  host: z.string().min(1).default("127.0.0.1"),
  serviceToken: z.string().optional(),
  webhookSecret: z.string().optional(),
});

// ── 模型提供商 ──

export const modelApiSchema = z.enum(["openai", "anthropic", "ollama"]);

export const modelDefinitionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  api: modelApiSchema.optional(),
  contextWindow: z.number().int().positive().optional(),
  maxTokens: z.number().int().positive().optional(),
  input: z.array(z.enum(["text", "image"])).optional(),
  cost: z.object({
    input: z.number().min(0).default(0),
    output: z.number().min(0).default(0),
    cacheRead: z.number().min(0).optional(),
    cacheWrite: z.number().min(0).optional(),
  }).optional(),
});

export const providerConfigSchema = z.object({
  baseUrl: z.string().optional(),
  apiKey: z.string().optional(),
  api: modelApiSchema.optional(),
  headers: z.record(z.string()).optional(),
  models: z.array(modelDefinitionSchema).default([]),
});

export const modelsConfigSchema = z.object({
  providers: z.record(providerConfigSchema).default({}),
});

// ── Agent ──

export const agentModelSelectionSchema = z.object({
  primary: z.string().min(1),
  fallbacks: z.array(z.string().min(1)).optional(),
});

export const agentRetrySchema = z.object({
  maxRetries: z.number().int().min(0).max(10).default(2),
  backoffMs: z.number().int().min(100).default(500),
  backoffMaxMs: z.number().int().min(1000).default(10000),
  jitter: z.boolean().default(true),
});

export const agentConfigSchema = z.object({
  model: z.union([z.string().min(1), agentModelSelectionSchema]).default("openai/gpt-4o"),
  systemPrompt: z.string().default("You are a helpful AI assistant."),
  maxTurns: z.number().int().min(1).max(200).default(50),
  maxTokens: z.number().int().min(1).max(100000).default(4096),
  temperature: z.number().min(0).max(2).default(0.7),
  retry: agentRetrySchema.default({}),
});

// ── 会话 / 内存 ──

export const sessionSchema = z.object({
  dbPath: z.string().optional(),
});

export const memorySchema = z.object({
  externalProviderUrl: z.string().url().optional(),
});

// ── 旧格式凭证（向后兼容） ──

export const credentialSchema = z.object({
  provider: z.string().min(1),
  apiKey: z.string().min(1),
  baseUrl: z.string().optional(),
  priority: z.number().int().min(0).optional(),
});

// ── MCP ──

const mcpServerConfigSchema = z.object({
  transport: z.enum(["stdio", "sse"]),
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  env: z.record(z.string()).optional(),
  cwd: z.string().optional(),
  url: z.string().optional(),
  headers: z.record(z.string()).optional(),
});

const mcpConfigSchema = z.object({
  servers: z.record(mcpServerConfigSchema).default({}),
});

// ── Cron ──

const cronJobSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  schedule: z.string().min(1),
  prompt: z.string().min(1),
  channelId: z.string().optional(),
  chatId: z.string().optional(),
  enabled: z.boolean().default(true),
  lastRunAt: z.number().optional(),
  nextRunAt: z.number().optional(),
});

const cronConfigSchema = z.object({
  jobs: z.array(cronJobSchema).default([]),
  tickIntervalMs: z.number().int().min(1000).optional(),
});

// ── Channels ──

const telegramConfigSchema = z.object({
  enabled: z.boolean().default(false),
  botToken: z.string().optional(),
  allowedUsers: z.array(z.string()).optional(),
  allowedGroups: z.array(z.string()).optional(),
});

const channelsConfigSchema = z.object({
  telegram: telegramConfigSchema.optional(),
});

const voiceProviderSchema = z.enum(["openai", "browser", "local", "elevenlabs"]);
const voiceConfigSchema = z.object({
  sttProvider: voiceProviderSchema.default("openai"),
  ttsProvider: voiceProviderSchema.default("openai"),
  openaiApiKey: z.string().optional(),
  openaiBaseUrl: z.string().optional(),
  elevenlabsApiKey: z.string().optional(),
  voiceId: z.string().optional(),
  language: z.string().optional(),
  ttsModel: z.string().optional(),
});

// ── 完整配置 ──

export const appConfigSchema = z.object({
  gateway: gatewaySchema.default({}),
  models: modelsConfigSchema.default({}),
  agent: agentConfigSchema.default({}),
  session: sessionSchema.default({}),
  memory: memorySchema.default({}),
  logLevel: z.enum(["debug", "info", "warn", "error"]).default("info"),
  pluginsDir: z.string().optional(),
  extensionsDir: z.string().optional(),
  skillsDir: z.string().optional(),
  mcp: mcpConfigSchema.optional(),
  cron: cronConfigSchema.optional(),
  channels: channelsConfigSchema.optional(),
  voice: voiceConfigSchema.optional(),
  // 向后兼容：旧格式 credentials[] 仍然接受
  credentials: z.array(credentialSchema).optional(),
});

export type RawAppConfig = z.input<typeof appConfigSchema>;
