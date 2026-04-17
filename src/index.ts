#!/usr/bin/env node
/**
 * OpenHermes — Unified AI Gateway & Agent Platform
 *
 * Merging the best of OpenClaw (TypeScript gateway) and Hermes (Python agent).
 */

// Also serve as CLI entry point
export { main } from "./cli/index.js";

// Core: Error Classification
export { classifyError, FailoverReason } from "./core/errors/classifier.js";
export type { ClassifiedError, ClassifyInput } from "./core/errors/types.js";

// Core: Model Metadata & Pricing
export { estimateUsageCost, normalizeUsage, getPricing } from "./core/models/pricing.js";
export { getContextLength, getModelCapabilities, resolveProvider, DEFAULT_CONTEXT_LENGTHS } from "./core/models/metadata.js";
export type { PricingEntry, CostResult, Usage, CostStatus, CostSource, ModelCapabilities, Provider } from "./core/models/types.js";

// Core: Session Store
export { SessionStore } from "./core/session/store.js";
export type { Session, Message, SessionCreateInput, MessageAppendInput, SessionEndInput, SearchResult } from "./core/session/types.js";

// Core: Context Compression
export { ContextCompressor } from "./core/context/compressor.js";
export { ContextEngine } from "./core/context/engine.js";
export type { ContextMessage, CompressionResult, CompressionConfig } from "./core/context/types.js";

// Core: Credential Pool
export { CredentialPool } from "./core/credentials/pool.js";
export type { PooledCredential, RotationStrategy, CredentialPoolConfig } from "./core/credentials/types.js";

// Core: Memory Manager
export { MemoryManager } from "./core/memory/manager.js";
export { BuiltinMemoryProvider } from "./core/memory/builtin.js";
export type { MemoryProvider, MemoryEntry, MemorySearchResult } from "./core/memory/types.js";

// Core: Voice
export { VoiceManager } from "./core/voice/voice.js";
export type { VoiceConfig, VoiceProvider, TranscriptionResult, SynthesisResult } from "./core/voice/voice.js";

// Core: Insights Engine
export { InsightsEngine } from "./core/insights/engine.js";
export type { OverviewStats, ModelBreakdown, PlatformBreakdown, ToolBreakdown, ActivityPatterns, NotableSession, InsightsReport } from "./core/insights/types.js";

// Core: Budget
export { BudgetService } from "./core/budget/service.js";
export type { Budget, BudgetCreateInput, BudgetStatus, BudgetRecord } from "./core/budget/types.js";

// Core: Audit
export { AuditService } from "./core/audit/service.js";
export type { AuditEntry, AuditQuery, AuditStats, ApprovalStatus } from "./core/audit/types.js";

// Core: Routing
export { ModelRouter } from "./core/routing/resolver.js";
export type { Tier, RoutingRule, ResolvedModel, RoutingConfig } from "./core/routing/types.js";

// Utils
export { estimateTokens, estimateMessagesTokens } from "./utils/tokenizer.js";
export { log, setLogLevel } from "./utils/logger.js";

// Config
export { loadConfig, loadConfigFile, generateDefaultConfig } from "./config/loader.js";
export { appConfigSchema } from "./config/schema.js";
export type { AppConfig, GatewayConfig, AgentConfig, AgentRetryConfig, ModelsConfig, ProviderConfig, ModelDefinition, ModelApi, CredentialEntry, VoiceConfig as AppVoiceConfig } from "./config/types.js";

// CLI
export { buildCLI } from "./cli/index.js";
export { runOnboard } from "./cli/onboard.js";
export type { OnboardOptions } from "./cli/onboard.js";

// Gateway
export { GatewayServer } from "./gateway/server.js";

// Agent
export { AgentEngine, DEFAULT_AGENT_CONFIG } from "./agent/engine.js";
export { ToolRegistry } from "./agent/tool-registry.js";
export { OpenAIAdapter } from "./agent/adapters/openai.js";
export { AnthropicAdapter } from "./agent/adapters/anthropic.js";
export type { ModelAdapter, ChatMessage, ChatResponse, ToolCall, ToolDefinition, ChatRequest, StreamChunk } from "./agent/adapters/base.js";

// Channels (Phase 5: 20+ platform adapters)
export { BaseChannelAdapter, ChannelRegistry } from "./channels/index.js";
export { TelegramAdapter } from "./channels/telegram.js";
export { DiscordAdapter } from "./channels/discord.js";
export { SlackAdapter } from "./channels/slack.js";
export { WhatsAppAdapter } from "./channels/whatsapp.js";
export { WeChatAdapter } from "./channels/wechat.js";
export { WeComAdapter } from "./channels/wecom.js";
export { DingTalkAdapter } from "./channels/dingtalk.js";
export { FeishuAdapter } from "./channels/feishu.js";
export { LineAdapter } from "./channels/line.js";
export { KakaoTalkAdapter } from "./channels/kakaotalk.js";
export { MatrixAdapter } from "./channels/matrix.js";
export { IrcAdapter } from "./channels/irc.js";
export { EmailAdapter } from "./channels/email.js";
export { SmsAdapter } from "./channels/sms.js";
export { WebSocketAdapter } from "./channels/websocket.js";
export { MattermostAdapter } from "./channels/mattermost.js";
export { RocketChatAdapter } from "./channels/rocketchat.js";
export { TeamsAdapter } from "./channels/teams.js";
export { GoogleChatAdapter } from "./channels/google-chat.js";
export { ZendeskAdapter } from "./channels/zendesk.js";
export { WebhookChannel } from "./channels/webhook.js";
export type { ChannelAdapter, ChannelMessage, ChannelReply, ChannelConfig, ChannelEvent, ChannelEventHandler } from "./channels/base.js";

// Phase 6: Self-Learning + A/B Testing
export { LearningLoop, FeedbackCollector, KnowledgeExtractor, QualityEvaluator, ABTestFramework } from "./core/learning/index.js";
export type { FeedbackEntry, KnowledgeEntry, QualityScore, LearningReport, Experiment, ExperimentVariant, ExperimentResult, VariantStats } from "./core/learning/index.js";

// Plugins
export { PluginRegistry } from "./plugins/registry.js";
export { discoverAndRegister } from "./plugins/loader.js";
export type { Plugin, PluginDescriptor, PluginContext, PluginPermission, PluginState } from "./plugins/types.js";
export type { PluginRegistryDeps } from "./plugins/registry.js";

// Unified capability contributions
export {
  describePluginContribution,
  describeExtensionContribution,
  describeSkillContribution,
  summarizeContributions,
} from "./capabilities/contributions.js";
export type {
  ContributionKind,
  ContributionRuntime,
  ContributionStatus,
  ContributionSource,
  ContributionCapabilities,
  ContributionManifest,
  ContributionMigration,
  ContributionRecord,
} from "./capabilities/contributions.js";

// Phase 4: Persistence
export { DatabaseManager } from "./core/persistence/database.js";

// Phase 4: Security
export { PairingManager } from "./core/security/pairing.js";
export { ApprovalManager } from "./core/security/approval.js";
export { PermissionManager, ALL_PERMISSIONS } from "./core/security/permissions.js";
export { SandboxExecutor } from "./core/security/sandbox.js";
export type { PairingRequest, PairedUser } from "./core/security/pairing.js";
export type { ApprovalRequest, ApprovalRule, ApprovalScope, ApprovalRequestStatus, ApprovalDecision } from "./core/security/approval.js";
export type { Permission, UserRole, PermissionCheckResult } from "./core/security/permissions.js";
export type { SandboxConfig, SandboxResult } from "./core/security/sandbox.js";

// Phase 4: Search
export { SessionSearch } from "./core/session/search.js";
export type { SearchOptions, SearchResult as FtSearchResult } from "./core/session/search.js";

// Phase 4: Worker Pool
export { AgentWorkerPool } from "./agent/worker-pool.js";
export type { AgentSpawnConfig, AgentWorker } from "./agent/worker-pool.js";

// Auto-start CLI when run directly (not when imported as a library)
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
const __main = fileURLToPath(import.meta.url);
const __script = process.argv[1] ? resolve(process.argv[1]) : "";
if (__script === __main || __script === resolve(__main)) {
  const { main } = await import("./cli/index.js");
  await main();
}
