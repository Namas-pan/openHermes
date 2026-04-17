/** Configuration types for OpenHermes. */

import type { McpServerConfig as McpServerConfigBase, McpConfig as McpConfigBase } from "../mcp/types.js";
import type { CronJob as CronJobBase, CronConfig as CronConfigBase } from "../cron/types.js";
import type { VoiceConfig as VoiceConfigBase } from "../core/voice/voice.js";

export type McpServerConfig = McpServerConfigBase;
export type McpConfig = McpConfigBase;
export type CronJob = CronJobBase;
export type CronConfig = CronConfigBase;
export type VoiceConfig = VoiceConfigBase;

// ── 网关 ──

export interface GatewayConfig {
  port: number;
  host: string;
  serviceToken?: string;
  webhookSecret?: string;
}

// ── 模型提供商 ──

/** API 协议类型 */
export type ModelApi = "openai" | "anthropic" | "ollama";

/** 提供商下的模型定义 */
export interface ModelDefinition {
  /** 模型 ID（在 provider 内唯一） */
  id: string;
  /** 显示名称 */
  name: string;
  /** 覆盖 provider 级别的 api 协议（可选） */
  api?: ModelApi;
  /** 上下文窗口大小（可选） */
  contextWindow?: number;
  /** 最大输出 tokens（可选） */
  maxTokens?: number;
  /** 支持的输入类型 */
  input?: ("text" | "image")[];
  /** 费用信息（每百万 tokens，美元） */
  cost?: { input: number; output: number; cacheRead?: number; cacheWrite?: number };
}

/** 模型提供商定义 */
export interface ProviderConfig {
  /** API 基础 URL（openai/ollama 必填，anthropic 可省略用官方默认） */
  baseUrl?: string;
  /** API Key（支持 ${ENV_VAR} 引用） */
  apiKey?: string;
  /** API 协议，默认 "openai" */
  api?: ModelApi;
  /** 额外 HTTP 请求头 */
  headers?: Record<string, string>;
  /** 该提供商下的模型列表。空数组表示支持任意模型 ID */
  models: ModelDefinition[];
}

/** 模型配置 */
export interface ModelsConfig {
  /** 提供商映射，key 为提供商名称 */
  providers: Record<string, ProviderConfig>;
}

// ── Agent ──

/** provider/model-id 格式的模型引用 */
export type ModelRef = string;

/** Agent 模型选择配置 */
export interface AgentModelSelection {
  /** 主模型引用 */
  primary: ModelRef;
  /** 降级备选模型列表（按优先级排序） */
  fallbacks?: ModelRef[];
}

/** Agent 重试配置 */
export interface AgentRetryConfig {
  maxRetries: number;
  backoffMs: number;
  backoffMaxMs: number;
  jitter: boolean;
}

/** Agent 配置 */
export interface AgentConfig {
  /** 模型选择：支持字符串或 primary+fallbacks 对象 */
  model: string | AgentModelSelection;
  /** 系统提示词 */
  systemPrompt: string;
  /** 最大对话轮次 */
  maxTurns: number;
  /** 最大输出 tokens */
  maxTokens: number;
  /** 温度 */
  temperature: number;
  /** 重试配置 */
  retry: AgentRetryConfig;
}

// ── 会话 / 内存 / 其他 ──

export interface SessionConfig {
  dbPath?: string;
}

export interface MemoryConfig {
  externalProviderUrl?: string;
}

/** @deprecated 旧格式凭证，保留向后兼容 */
export interface CredentialEntry {
  provider: string;
  apiKey: string;
  baseUrl?: string;
  priority?: number;
}

/** 完整应用配置 */
export interface AppConfig {
  gateway: GatewayConfig;
  models: ModelsConfig;
  agent: AgentConfig;
  session: SessionConfig;
  memory: MemoryConfig;
  logLevel: string;
  pluginsDir?: string;
  extensionsDir?: string;
  skillsDir?: string;
  mcp?: McpConfig;
  cron?: CronConfig;
  channels?: {
    telegram?: {
      enabled: boolean;
      botToken?: string;
      allowedUsers?: string[];
      allowedGroups?: string[];
    };
  };
  browser?: BrowserConfig;
  voice?: VoiceConfig;
  learning?: LearningConfig;
  /** Dangerous host tools (shell, file read/write/edit). Default: disabled for safety. */
  dangerousTools?: boolean;
}

/** Browser automation configuration */
export interface BrowserConfig {
  enabled?: boolean;
  headless?: boolean;
  cdpPort?: number;
  executablePath?: string;
  noSandbox?: boolean;
}

/** Self-learning system configuration (Phase 6). */
export interface LearningConfig {
  /** Enable/disable learning system (default: true) */
  enabled?: boolean;
  /** Auto-inject learned knowledge into agent system prompt (default: true) */
  autoInject?: boolean;
  /** Minimum confidence for knowledge injection (default: 0.6) */
  minConfidence?: number;
  /** Max knowledge entries per prompt injection (default: 15) */
  maxKnowledge?: number;
}
