/** Agent engine — core conversation loop with tool use.
 *
 * Inspired by both OpenClaw's agent-command and Hermes's AIAgent.
 * Single adapter, sequential tool calls. Model-level fallback is
 * handled by the caller (gateway/server) using the config resolver.
 * Sub-agent orchestration is injected via the orchestrator.
 */

import type { ModelAdapter, ChatMessage, ChatResponse } from "./adapters/base.js";
import { ToolRegistry } from "./tool-registry.js";
import { ScopedToolRegistry } from "./scoped-registry.js";
import type { SubagentOrchestrator } from "./orchestrator.js";
import { createSpawnTool } from "./tools/spawn-tool.js";
import { createSubagentListTool } from "./tools/subagent-list-tool.js";
import { createSubagentKillTool } from "./tools/subagent-kill-tool.js";
import { IterationBudget } from "./budget.js";
import type { Skill } from "../skills/types.js";
import { classifyError } from "../core/errors/classifier.js";
import { ContextCompressor } from "../core/context/compressor.js";
import type { CompressionConfig, ContextMessage } from "../core/context/types.js";
import { DEFAULT_COMPRESSION_CONFIG, SUMMARY_PROMPT } from "../core/context/types.js";
import { getContextLength } from "../core/models/metadata.js";
import { estimateTokens } from "../utils/tokenizer.js";

export interface AgentConfig {
  /** System prompt */
  systemPrompt: string;
  /** Model to use */
  model: string;
  /** Max conversation turns (default 50) */
  maxTurns: number;
  /** Max tokens per response */
  maxTokens: number;
  /** Temperature */
  temperature: number;
  /** Max retries on retryable errors (default 0 — no retry). */
  maxRetries: number;
  /** Base backoff in ms (default 500). */
  retryBackoffMs: number;
  /** Backoff cap in ms (default 10000). */
  retryBackoffMaxMs: number;
  /** Apply ±20% jitter to backoff (default true). */
  retryJitter: boolean;
  /** Injectable sleep fn (tests override). */
  sleep?: (ms: number) => Promise<void>;
}

export const DEFAULT_AGENT_CONFIG: AgentConfig = {
  systemPrompt: "You are a helpful AI assistant.",
  model: "claude-sonnet-4-6",
  maxTurns: 50,
  maxTokens: 4096,
  temperature: 0.7,
  maxRetries: 0,
  retryBackoffMs: 500,
  retryBackoffMaxMs: 10000,
  retryJitter: true,
};

export interface AgentResult {
  /** Final response text */
  content: string;
  /** Total turns executed */
  turns: number;
  /** Total token usage */
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
  /** Tool calls made */
  toolCalls: Array<{
    name: string;
    arguments: string;
    result: string;
  }>;
  /** Whether the agent completed normally */
  finished: boolean;
  /** Stop reason */
  stopReason: string;
  /** Runtime context compression stats */
  compression: {
    applied: boolean;
    count: number;
    summariesGenerated: number;
    lastTokensBefore: number;
    lastTokensAfter: number;
  };
  /** Optional runtime debug snapshot for operator inspection. */
  debug?: AgentDebugSnapshot;
}

export interface AgentDebugMessagePreview {
  index: number;
  role: ChatMessage["role"];
  contentPreview: string;
}

export interface AgentDebugSnapshot {
  capturedAt: number;
  request: {
    model: string;
    surface: string | null;
    skill: string | null;
    toolCount: number;
    historyMessages: number;
    conversationMessages: number;
  };
  prompt: {
    baseSystemPrompt: string;
    memorySection: string | null;
    learningSection: string | null;
    skillSystemPrompt: string | null;
    finalSystemPrompt: string;
  };
  compression: {
    applied: boolean;
    count: number;
    summariesGenerated: number;
    lastTokensBefore: number;
    lastTokensAfter: number;
    lastMessagesBefore: number;
    lastMessagesAfter: number;
    lastSummary: string | null;
    beforePreview: AgentDebugMessagePreview[];
    afterPreview: AgentDebugMessagePreview[];
  };
}

export interface AgentDebugSnapshotSeed {
  capturedAt?: number;
  request?: Partial<AgentDebugSnapshot["request"]>;
  prompt?: Partial<AgentDebugSnapshot["prompt"]>;
  compression?: Partial<AgentDebugSnapshot["compression"]>;
}

export interface AgentEngineOptions {
  /** Sub-agent orchestrator (enables spawn tool) */
  orchestrator?: SubagentOrchestrator;
  /** Context ID for sub-agent tracking */
  contextId?: string;
  /** Nesting depth (0 = root agent) */
  depth?: number;
  /** Abort signal for cancelling the run */
  abortSignal?: AbortSignal;
  /** Injectable context compressor (tests can override trigger logic). */
  contextCompressor?: ContextCompressor;
  /** Optional overrides for context compression thresholds. */
  compressionConfig?: Partial<CompressionConfig>;
  /** Capture an operator-facing debug snapshot for this run. */
  captureDebug?: boolean;
  /** Seed prompt/request debug metadata computed outside the engine. */
  debugSnapshot?: AgentDebugSnapshotSeed;
}

export class AgentEngine {
  private adapter: ModelAdapter;
  private registry: ToolRegistry;
  private config: AgentConfig;
  private orchestrator?: SubagentOrchestrator;
  private contextId: string;
  private depth: number;
  private abortSignal?: AbortSignal;
  private contextCompressor: ContextCompressor;
  private compressionConfig: Partial<CompressionConfig>;
  private captureDebug: boolean;
  private debugSnapshot: AgentDebugSnapshot | null;

  constructor(
    adapter: ModelAdapter,
    registry: ToolRegistry,
    config?: Partial<AgentConfig>,
    options?: AgentEngineOptions,
  ) {
    this.adapter = adapter;
    this.config = { ...DEFAULT_AGENT_CONFIG, ...config };
    this.orchestrator = options?.orchestrator;
    this.contextId = options?.contextId ?? `ctx_${Date.now().toString(36)}`;
    this.depth = options?.depth ?? 0;
    this.abortSignal = options?.abortSignal;
    this.contextCompressor = options?.contextCompressor ?? new ContextCompressor();
    this.compressionConfig = options?.compressionConfig ?? {};

    // Build the effective registry: parent + sub-agent tools
    if (this.orchestrator) {
      const subRegistry = this.getRegistry();
      if (this.depth < subRegistry.getConfig().maxDepth) {
        // Use a local registry that wraps the parent and adds spawn tools
        const local = registry.clone();
        // Add sub-agent tools
        local.register(createSpawnTool(this.orchestrator, this.contextId, this.depth + 1));
        local.register(createSubagentListTool(this.orchestrator, this.contextId));
        local.register(createSubagentKillTool(this.orchestrator, this.contextId));
        this.registry = local;
      } else {
        this.registry = registry;
      }
    } else {
      this.registry = registry;
    }
    this.captureDebug = options?.captureDebug ?? false;
    this.debugSnapshot = this.captureDebug
      ? this.createDebugSnapshot(options?.debugSnapshot)
      : null;
  }

  /** Get the sub-agent registry (convenience). */
  private getRegistry(): ReturnType<NonNullable<SubagentOrchestrator["getRegistry"]>> {
    return this.orchestrator!.getRegistry();
  }

  /** Run the agent loop: chat → tool call → chat → ... → done. */
  async run(
    userMessage: string,
    conversationHistory: ChatMessage[] = [],
    onStream?: (text: string) => void,
  ): Promise<AgentResult> {
    let messages: ChatMessage[] = [
      ...conversationHistory,
      { role: "user", content: userMessage },
    ];

    const budget = new IterationBudget(this.config.maxTurns);
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    const toolCallLog: AgentResult["toolCalls"] = [];
    let turns = 0;
    let finished = false;
    let stopReason = "max_turns";
    let lastContent = "";
    const compressionStats: AgentResult["compression"] = {
      applied: false,
      count: 0,
      summariesGenerated: 0,
      lastTokensBefore: 0,
      lastTokensAfter: 0,
    };
    if (this.debugSnapshot) {
      this.debugSnapshot.capturedAt = Date.now();
      this.debugSnapshot.request.model = this.config.model;
      this.debugSnapshot.request.toolCount = this.registry.getDefinitions().length;
      this.debugSnapshot.request.historyMessages = conversationHistory.length;
      this.debugSnapshot.request.conversationMessages = messages.length;
      this.debugSnapshot.prompt.finalSystemPrompt = this.config.systemPrompt;
    }

    while (budget.consume()) {
      // Check abort signal
      if (this.abortSignal?.aborted) {
        stopReason = "aborted";
        break;
      }

      let response;
      try {
        const messagesBeforeCompression = messages;
        const compression = await this.maybeCompressMessages(messages);
        if (compression) {
          messages = compression.messages;
          compressionStats.applied = true;
          compressionStats.count++;
          compressionStats.lastTokensBefore = compression.result.tokensBefore;
          compressionStats.lastTokensAfter = compression.result.tokensAfter;
          if (compression.result.summary) {
            compressionStats.summariesGenerated++;
          }
          totalInputTokens += compression.usage.inputTokens;
          totalOutputTokens += compression.usage.outputTokens;
          if (this.debugSnapshot) {
            this.debugSnapshot.compression.applied = true;
            this.debugSnapshot.compression.count = compressionStats.count;
            this.debugSnapshot.compression.summariesGenerated = compressionStats.summariesGenerated;
            this.debugSnapshot.compression.lastTokensBefore = compression.result.tokensBefore;
            this.debugSnapshot.compression.lastTokensAfter = compression.result.tokensAfter;
            this.debugSnapshot.compression.lastMessagesBefore = messagesBeforeCompression.length;
            this.debugSnapshot.compression.lastMessagesAfter = compression.messages.length;
            this.debugSnapshot.compression.lastSummary = compression.result.summary;
            this.debugSnapshot.compression.beforePreview =
              this.buildDebugMessagePreview(messagesBeforeCompression);
            this.debugSnapshot.compression.afterPreview =
              this.buildDebugMessagePreview(compression.messages);
          }
        }
        response = await this.callWithRetry(messages, onStream);
      } catch (classifiedReason) {
        stopReason = String(classifiedReason);
        break;
      }
      turns++;

      {
        totalInputTokens += response.usage.inputTokens;
        totalOutputTokens += response.usage.outputTokens;

        // Add assistant message to history
        const assistantMsg: ChatMessage = {
          role: "assistant",
          content: response.content,
          toolCalls: response.toolCalls,
        };
        messages.push(assistantMsg);

        lastContent = response.content ?? "";

        // Check if we're done (no tool calls)
        if (!response.toolCalls || response.toolCalls.length === 0) {
          finished = true;
          stopReason = response.finishReason;
          break;
        }

        // If budget exhausted after this turn, use grace call
        if (budget.isExhausted() && budget.canGraceCall()) {
          budget.useGraceCall();
          messages.push({
            role: "user",
            content: "[系统提示：迭代预算即将耗尽，请立即总结当前进展并给出最终回答，不要再调用工具。]",
          });
          continue;
        }

        // Execute tool calls in parallel
        const toolPromises = response.toolCalls.map(async (tc) => {
          let args: Record<string, unknown> = {};
          try {
            args = JSON.parse(tc.arguments);
          } catch {
            args = { raw: tc.arguments };
          }

          const result = await this.registry.execute(tc.name, args);

          return {
            log: {
              name: tc.name,
              arguments: tc.arguments,
              result: result.slice(0, 10000),
            },
            message: {
              role: "tool" as const,
              content: result,
              toolCallId: tc.id,
              toolName: tc.name,
            },
          };
        });

        const toolResults = await Promise.allSettled(toolPromises);
        for (const settled of toolResults) {
          if (settled.status === "fulfilled") {
            toolCallLog.push(settled.value.log);
            messages.push(settled.value.message);
          } else {
            // Tool failed — add error message
            toolCallLog.push({
              name: "error",
              arguments: "{}",
              result: settled.reason?.message ?? "Tool execution failed",
            });
          }
        }
      }
    }

    return {
      content: lastContent,
      turns,
      usage: {
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
      },
      toolCalls: toolCallLog,
      finished,
      stopReason,
      compression: compressionStats,
      debug: this.debugSnapshot ?? undefined,
    };
  }

  private getCompressionConfig(): CompressionConfig {
    return {
      ...DEFAULT_COMPRESSION_CONFIG,
      contextLength: getContextLength(this.config.model),
      ...this.compressionConfig,
    };
  }

  private toContextMessages(messages: ChatMessage[]): ContextMessage[] {
    return messages.map((message) => ({
      role: message.role,
      content: message.content ?? "",
      toolCallId: message.toolCallId,
      toolCalls: message.toolCalls ? JSON.stringify(message.toolCalls) : undefined,
      toolName: message.toolName,
    }));
  }

  private fromContextMessages(messages: ContextMessage[]): ChatMessage[] {
    return messages.map((message) => ({
      role: message.role,
      content: message.content,
      toolCallId: message.toolCallId,
      toolCalls: this.parseToolCalls(message.toolCalls),
      toolName: message.toolName,
    }));
  }

  private parseToolCalls(toolCalls?: string): ChatMessage["toolCalls"] {
    if (!toolCalls) return undefined;
    try {
      const parsed = JSON.parse(toolCalls) as unknown;
      return Array.isArray(parsed) ? parsed as ChatMessage["toolCalls"] : undefined;
    } catch {
      return undefined;
    }
  }

  private async maybeCompressMessages(messages: ChatMessage[]): Promise<{
    messages: ChatMessage[];
    result: Awaited<ReturnType<ContextCompressor["compress"]>>;
    usage: AgentResult["usage"];
  } | null> {
    const config = this.getCompressionConfig();
    const promptTokens = this.estimateTokens(messages);
    if (!this.contextCompressor.shouldCompress(promptTokens, config)) {
      return null;
    }

    let summaryUsage = { inputTokens: 0, outputTokens: 0 };
    const result = await this.contextCompressor.compress(
      this.toContextMessages(messages),
      promptTokens,
      config,
      async (text) => {
        const summary = await this.summarizeForCompression(text);
        summaryUsage = {
          inputTokens: summaryUsage.inputTokens + summary.usage.inputTokens,
          outputTokens: summaryUsage.outputTokens + summary.usage.outputTokens,
        };
        return summary.text;
      },
    );

    if (!result.compressed) {
      return null;
    }

    return {
      messages: this.fromContextMessages(result.messages),
      result,
      usage: summaryUsage,
    };
  }

  private async summarizeForCompression(text: string): Promise<{
    text: string;
    usage: AgentResult["usage"];
  }> {
    const response = await this.adapter.chat({
      model: this.config.model,
      systemPrompt: "You summarize earlier conversation state for context compression.",
      messages: [
        {
          role: "user",
          content: `${SUMMARY_PROMPT}\n\n${text}`,
        },
      ],
      maxTokens: Math.min(1024, this.config.maxTokens),
      temperature: 0.2,
    });
    return {
      text: response.content ?? "",
      usage: {
        inputTokens: response.usage.inputTokens,
        outputTokens: response.usage.outputTokens,
      },
    };
  }

  private async callWithRetry(
    messages: ChatMessage[],
    onStream?: (text: string) => void,
  ): Promise<ChatResponse> {
    const req = {
      model: this.config.model,
      messages,
      systemPrompt: this.config.systemPrompt,
      tools: this.registry.getDefinitions(),
      maxTokens: this.config.maxTokens,
      temperature: this.config.temperature,
    };
    const sleep =
      this.config.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

    let attempt = 0;
    while (true) {
      try {
        return onStream
          ? await this.adapter.chatStream(req, (chunk) => {
              if (chunk.type === "content" && chunk.content) onStream(chunk.content);
            })
          : await this.adapter.chat(req);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        console.error(`[agent] ${onStream ? "stream" : "chat"} error (attempt ${attempt}): ${error.message}`);
        const classified = classifyError({
          statusCode: 0,
          errorMessage: error.message,
          provider: this.adapter.provider,
          model: this.config.model,
        });
        if (!classified.retryable || attempt >= this.config.maxRetries) {
          const suffix =
            classified.retryable && attempt > 0 && attempt >= this.config.maxRetries
              ? ":retries_exhausted"
              : "";
          throw `error:${classified.reason}${suffix}`;
        }
        const base = Math.min(
          this.config.retryBackoffMs * 2 ** attempt,
          this.config.retryBackoffMaxMs,
        );
        const backoff = this.config.retryJitter
          ? base * (0.8 + Math.random() * 0.4)
          : base;
        await sleep(backoff);
        attempt++;
      }
    }
  }

  /** Apply a Skill for subsequent run() calls. */
  applySkill(skill: Skill, baseRegistry?: ToolRegistry): void {
    const { manifest, systemPrompt } = skill;
    this.config = {
      ...this.config,
      systemPrompt: systemPrompt || this.config.systemPrompt,
      model: manifest.model ?? this.config.model,
      temperature: manifest.temperature ?? this.config.temperature,
      maxTokens: manifest.maxTokens ?? this.config.maxTokens,
    };
    if (manifest.tools && manifest.tools.length > 0) {
      this.registry = new ScopedToolRegistry(
        baseRegistry ?? this.registry,
        manifest.tools,
      );
    }
    if (this.debugSnapshot) {
      this.debugSnapshot.request.model = this.config.model;
      this.debugSnapshot.request.toolCount = this.registry.getDefinitions().length;
      this.debugSnapshot.request.skill = manifest.name;
      this.debugSnapshot.prompt.skillSystemPrompt = systemPrompt || null;
      this.debugSnapshot.prompt.finalSystemPrompt = this.config.systemPrompt;
    }
  }

  /** Get the context ID (for sub-agent tracking). */
  getContextId(): string {
    return this.contextId;
  }

  /** Estimate tokens for current conversation. */
  estimateTokens(messages: ChatMessage[]): number {
    let total = estimateTokens(this.config.systemPrompt);
    for (const msg of messages) {
      total += 4; // Role overhead
      if (msg.content) total += estimateTokens(msg.content);
      if (msg.toolCalls) {
        for (const tc of msg.toolCalls) {
          total += estimateTokens(tc.arguments);
        }
      }
    }
    return total;
  }

  private createDebugSnapshot(seed?: AgentDebugSnapshotSeed): AgentDebugSnapshot {
    const promptSeed = seed?.prompt;
    const requestSeed = seed?.request;
    return {
      capturedAt: seed?.capturedAt ?? Date.now(),
      request: {
        model: requestSeed?.model ?? this.config.model,
        surface: requestSeed?.surface ?? null,
        skill: requestSeed?.skill ?? null,
        toolCount: requestSeed?.toolCount ?? this.registry.getDefinitions().length,
        historyMessages: requestSeed?.historyMessages ?? 0,
        conversationMessages: requestSeed?.conversationMessages ?? 0,
      },
      prompt: {
        baseSystemPrompt: promptSeed?.baseSystemPrompt ?? this.config.systemPrompt,
        memorySection: promptSeed?.memorySection ?? null,
        learningSection: promptSeed?.learningSection ?? null,
        skillSystemPrompt: promptSeed?.skillSystemPrompt ?? null,
        finalSystemPrompt: promptSeed?.finalSystemPrompt ?? this.config.systemPrompt,
      },
      compression: {
        applied: seed?.compression?.applied ?? false,
        count: seed?.compression?.count ?? 0,
        summariesGenerated: seed?.compression?.summariesGenerated ?? 0,
        lastTokensBefore: seed?.compression?.lastTokensBefore ?? 0,
        lastTokensAfter: seed?.compression?.lastTokensAfter ?? 0,
        lastMessagesBefore: seed?.compression?.lastMessagesBefore ?? 0,
        lastMessagesAfter: seed?.compression?.lastMessagesAfter ?? 0,
        lastSummary: seed?.compression?.lastSummary ?? null,
        beforePreview: seed?.compression?.beforePreview ?? [],
        afterPreview: seed?.compression?.afterPreview ?? [],
      },
    };
  }

  private buildDebugMessagePreview(messages: ChatMessage[]): AgentDebugMessagePreview[] {
    const mapped = messages.map((message, index) => ({
      index,
      role: message.role,
      contentPreview: this.describeDebugMessage(message),
    }));
    if (mapped.length <= 8) {
      return mapped;
    }
    const omitted = mapped.length - 8;
    return [
      ...mapped.slice(0, 4),
      {
        index: -1,
        role: "system",
        contentPreview: `... ${omitted} messages omitted ...`,
      },
      ...mapped.slice(-4),
    ];
  }

  private describeDebugMessage(message: ChatMessage): string {
    const parts: string[] = [];
    if (message.toolName) {
      parts.push(`[tool:${message.toolName}]`);
    }
    if (message.toolCalls && message.toolCalls.length > 0) {
      parts.push(
        `[tool calls:${message.toolCalls.map((toolCall) => toolCall.name).join(", ")}]`,
      );
    }
    if (message.content) {
      parts.push(message.content);
    }
    const joined = parts.join(" ").trim() || "(empty)";
    return joined.length > 240 ? `${joined.slice(0, 240)}...` : joined;
  }
}
