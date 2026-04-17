/** Channel registry - manages multiple channel adapters and routes messages.
 *
 * Receives inbound messages from channels, resolves sessions,
 * runs the agent, and sends replies back through the originating channel.
 */

import { createHash } from "node:crypto";
import type {
  ChannelAdapter,
  ChannelErrorInfo,
  ChannelEventHandler,
  ChannelHealthState,
  ChannelMessage,
  ChannelReliabilityStatus,
  ChannelReply,
} from "./base.js";
import type { ChatMessage, ToolCall } from "../agent/adapters/base.js";
import type { AgentEngine } from "../agent/engine.js";
import type { SessionStore } from "../core/session/store.js";

export interface ChannelRegistryConfig {
  /** Session ID prefix per channel */
  sessionPrefix?: string;
  /** Max retries for outbound reply/send on retryable errors. */
  replyMaxRetries?: number;
  /** Base backoff for retries in ms. */
  replyBackoffMs?: number;
  /** Max backoff for retries in ms. */
  replyBackoffMaxMs?: number;
  /** Apply jitter to retry backoff. */
  replyJitter?: boolean;
  /** Max number of recent errors to retain per channel. */
  recentErrorLimit?: number;
  /** Injectable sleep fn for tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface ChannelInfo extends ChannelReliabilityStatus {
  id: string;
  platform: string;
  connected: boolean;
  lastError?: string;
  lastEventAt?: number;
}

interface ChannelEntry {
  adapter: ChannelAdapter;
  lastError?: string;
  lastEventAt?: number;
  inFlight?: Promise<void>;
  lastReplyAt?: number;
  lastFailureAt?: number;
  failureCount: number;
  consecutiveFailures: number;
  successCount: number;
  retryCount: number;
  backoffUntil?: number;
  recentErrors: ChannelErrorInfo[];
}

interface ResolvedChannelSession {
  sessionId: string;
  store: SessionStore;
  history: ChatMessage[];
}

type ChannelAgent = Pick<AgentEngine, "run">;

const CHAT_SCOPE_KEYS = [
  "chatId",
  "conversationId",
  "roomId",
  "spaceName",
  "channel",
  "clientId",
  "from",
  "to",
  "channelId",
] as const;

const THREAD_SCOPE_KEYS = [
  "threadTs",
  "threadName",
  "threadId",
  "topicId",
  "replyToId",
] as const;

export class ChannelRegistry {
  private channels: Map<string, ChannelEntry> = new Map();
  private agentFactory: ((model?: string) => ChannelAgent) | null = null;
  private sessionStoreFactory: (() => Promise<SessionStore>) | null = null;
  private config: Required<ChannelRegistryConfig>;
  private running = false;

  constructor(config: ChannelRegistryConfig = {}) {
    this.config = {
      sessionPrefix: config.sessionPrefix ?? "channel",
      replyMaxRetries: config.replyMaxRetries ?? 2,
      replyBackoffMs: config.replyBackoffMs ?? 500,
      replyBackoffMaxMs: config.replyBackoffMaxMs ?? 5000,
      replyJitter: config.replyJitter ?? true,
      recentErrorLimit: config.recentErrorLimit ?? 5,
      sleep: config.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms))),
    };
  }

  /** Register a channel adapter. */
  register(channel: ChannelAdapter): void {
    this.channels.set(channel.id, {
      adapter: channel,
      failureCount: 0,
      consecutiveFailures: 0,
      successCount: 0,
      retryCount: 0,
      recentErrors: [],
    });
    console.log(`[channels] Registered: ${channel.id} (${channel.platform})`);
  }

  /** Unregister a channel. */
  unregister(id: string): boolean {
    return this.channels.delete(id);
  }

  /** Set the agent factory for creating engines per message. */
  setAgentFactory(factory: (model?: string) => ChannelAgent): void {
    this.agentFactory = factory;
  }

  /** Set the shared session store factory used for channel session continuity. */
  setSessionStoreFactory(factory: () => Promise<SessionStore>): void {
    this.sessionStoreFactory = factory;
  }

  private makeHandler(id: string): ChannelEventHandler {
    return (event) => {
      const entry = this.channels.get(id);
      if (entry) entry.lastEventAt = Date.now();
      if (event.type === "message") {
        this.handleMessage(id, event.message).catch((err) => {
          if (entry) this.recordError(entry, `Inbound handling failed: ${(err as Error).message}`, "event");
          console.error(`[channels] Error handling message: ${err}`);
        });
      } else if (event.type === "error") {
        if (entry) this.recordError(entry, event.error.message, "event");
        console.error(`[channels] Channel error: ${event.error.message}`);
      } else if (event.type === "connected") {
        if (entry) {
          entry.lastError = undefined;
          entry.backoffUntil = undefined;
        }
      }
    };
  }

  /** Start all registered channels. */
  async startAll(): Promise<void> {
    if (this.running) return;
    for (const [id, entry] of this.channels) {
      try {
        await entry.adapter.start(this.makeHandler(id));
        console.log(`[channels] Started: ${id}`);
      } catch (err) {
        this.recordError(entry, (err as Error).message, "start");
        console.error(`[channels] Failed to start ${id}: ${entry.lastError}`);
      }
    }
    this.running = true;
  }

  /** Stop all channels. */
  async stopAll(): Promise<void> {
    for (const [id, entry] of this.channels) {
      try {
        await entry.adapter.stop();
        console.log(`[channels] Stopped: ${id}`);
      } catch (err) {
        console.error(`[channels] Error stopping ${id}: ${(err as Error).message}`);
      }
    }
    this.running = false;
  }

  /** Start a single channel by id. Idempotent: returns immediately if already connected. */
  async startChannel(id: string): Promise<void> {
    const entry = this.channels.get(id);
    if (!entry) throw new Error(`channel not found: ${id}`);
    if (entry.adapter.isConnected()) return;
    if (entry.inFlight) return entry.inFlight;
    entry.inFlight = (async () => {
      try {
        await entry.adapter.start(this.makeHandler(id));
        entry.lastError = undefined;
      } catch (err) {
        this.recordError(entry, (err as Error).message, "start");
        throw err;
      } finally {
        entry.inFlight = undefined;
      }
    })();
    return entry.inFlight;
  }

  /** Stop a single channel by id. */
  async stopChannel(id: string): Promise<void> {
    const entry = this.channels.get(id);
    if (!entry) throw new Error(`channel not found: ${id}`);
    if (!entry.adapter.isConnected()) return;
    if (entry.inFlight) return entry.inFlight;
    entry.inFlight = (async () => {
      try {
        await entry.adapter.stop();
      } catch (err) {
        this.recordError(entry, (err as Error).message, "stop");
        throw err;
      } finally {
        entry.inFlight = undefined;
      }
    })();
    return entry.inFlight;
  }

  /** List all channels with current status. */
  listChannels(): ChannelInfo[] {
    return Array.from(this.channels.entries()).map(([id, entry]) => ({
      id,
      platform: entry.adapter.platform,
      connected: entry.adapter.isConnected(),
      health: this.getHealth(entry),
      lastError: entry.lastError,
      lastEventAt: entry.lastEventAt,
      lastReplyAt: entry.lastReplyAt,
      lastFailureAt: entry.lastFailureAt,
      failureCount: entry.failureCount,
      consecutiveFailures: entry.consecutiveFailures,
      successCount: entry.successCount,
      retryCount: entry.retryCount,
      backoffUntil: entry.backoffUntil,
      recentErrors: [...entry.recentErrors],
    }));
  }

  /** Get adapter by id (for read-only access). */
  getChannel(id: string): ChannelAdapter | undefined {
    return this.channels.get(id)?.adapter;
  }

  /** Route an inbound message through the agent and reply. */
  private async handleMessage(sourceChannelId: string, message: ChannelMessage): Promise<void> {
    if (!this.agentFactory) {
      console.warn("[channels] No agent factory configured, dropping message");
      return;
    }

    const entry = this.channels.get(sourceChannelId);
    const channel = entry?.adapter;
    if (!entry || !channel) {
      console.warn(`[channels] No channel found for source ${sourceChannelId}`);
      return;
    }

    const agent = this.agentFactory();
    const session = await this.resolveSession(channel, message);

    console.log(`[channels] Processing message from ${channel.platform}/${message.userId}: ${message.content.slice(0, 100)}`);

    try {
      const result = await agent.run(message.content, session?.history ?? []);

      if (session) {
        this.appendSessionExchange(session.store, session.sessionId, message.content, result.content ?? "");
      }

      if (result.content) {
        await this.deliverReply(entry, message, {
          content: result.content,
          metadata: session ? { sessionId: session.sessionId } : undefined,
        });
      }
    } catch (err) {
      this.recordError(entry, `Agent error: ${(err as Error).message}`, "event");
      console.error(`[channels] Agent error: ${(err as Error).message}`);
      await this.deliverReply(entry, message, {
        content: "抱歉，处理消息时出现错误。",
      }).catch(() => {});
    }
  }

  private async resolveSession(
    channel: ChannelAdapter,
    message: ChannelMessage,
  ): Promise<ResolvedChannelSession | null> {
    if (!this.sessionStoreFactory) return null;

    const store = await this.sessionStoreFactory();
    const sessionId = this.buildSessionId(channel, message);
    if (!store.getSession(sessionId)) {
      store.createSession({
        id: sessionId,
        source: channel.platform,
        userId: `${channel.id}:${message.userId}`,
        title: message.content.slice(0, 80),
      });
    }

    return {
      sessionId,
      store,
      history: this.buildConversationHistory(store.getMessages(sessionId, 200)),
    };
  }

  private buildSessionId(channel: ChannelAdapter, message: ChannelMessage): string {
    const chatScope = this.getScopeValue(message.metadata, CHAT_SCOPE_KEYS) ?? message.userId;
    const threadScope = this.getScopeValue(message.metadata, THREAD_SCOPE_KEYS) ?? "-";
    const seed = `channel=${channel.id}|user=${message.userId}|chat=${chatScope}|thread=${threadScope}`;
    const digest = createHash("sha1").update(seed).digest("hex").slice(0, 24);
    return `${this.config.sessionPrefix}_${digest}`;
  }

  private getScopeValue(
    metadata: ChannelMessage["metadata"],
    keys: readonly string[],
  ): string | null {
    if (!metadata) return null;
    for (const key of keys) {
      const value = metadata[key];
      if (typeof value === "string" && value.length > 0) return value;
      if (typeof value === "number" || typeof value === "boolean") return String(value);
    }
    return null;
  }

  private buildConversationHistory(messages: ReturnType<SessionStore["getMessages"]>): ChatMessage[] {
    const history: ChatMessage[] = [];
    for (const message of messages) {
      const role = this.normalizeRole(message.role);
      if (!role) continue;
      history.push({
        role,
        content: message.content ?? "",
        toolCallId: message.toolCallId ?? undefined,
        toolCalls: this.parseToolCalls(message.toolCalls),
        toolName: message.toolName ?? undefined,
      });
    }
    return history;
  }

  private normalizeRole(role: string): ChatMessage["role"] | null {
    if (role === "system" || role === "user" || role === "assistant" || role === "tool") {
      return role;
    }
    return null;
  }

  private parseToolCalls(toolCalls: string | null): ToolCall[] | undefined {
    if (!toolCalls) return undefined;
    try {
      const parsed = JSON.parse(toolCalls) as unknown;
      return Array.isArray(parsed) ? parsed as ToolCall[] : undefined;
    } catch {
      return undefined;
    }
  }

  private appendSessionExchange(
    store: SessionStore,
    sessionId: string,
    userContent: string,
    assistantContent: string,
  ): void {
    store.appendMessage(sessionId, { role: "user", content: userContent });
    store.appendMessage(sessionId, { role: "assistant", content: assistantContent });
  }

  /** Send a message to a specific channel and chat. */
  async sendToChannel(channelId: string, chatId: string, text: string): Promise<boolean> {
    const entry = this.channels.get(channelId);
    if (!entry) return false;

    const msg: ChannelMessage = {
      id: `outbound_${Date.now()}`,
      userId: chatId,
      content: "",
      metadata: { chatId, isOutbound: true },
      timestamp: new Date(),
    };

    try {
      await this.deliverReply(entry, msg, { content: text });
      return true;
    } catch {
      return false;
    }
  }

  private async deliverReply(entry: ChannelEntry, message: ChannelMessage, reply: ChannelReply): Promise<void> {
    await this.waitForBackoff(entry);

    let attempt = 0;
    let lastError: Error | null = null;
    const maxAttempts = this.config.replyMaxRetries + 1;

    while (attempt < maxAttempts) {
      try {
        await entry.adapter.reply(message, reply);
        entry.successCount++;
        entry.consecutiveFailures = 0;
        entry.lastReplyAt = Date.now();
        entry.lastError = undefined;
        entry.backoffUntil = undefined;
        return;
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        lastError = error;
        const retryable = this.isRetryableReplyError(error);
        const hasNextAttempt = attempt < maxAttempts - 1;

        if (retryable && hasNextAttempt) {
          const delay = this.computeBackoffMs(error, attempt);
          entry.retryCount++;
          entry.backoffUntil = Date.now() + delay;
          this.pushRecentError(entry, {
            message: `Attempt ${attempt + 1} failed: ${error.message}`,
            at: Date.now(),
            phase: "reply",
          });
          await this.config.sleep(delay);
          attempt++;
          continue;
        }

        entry.failureCount++;
        entry.consecutiveFailures++;
        entry.lastFailureAt = Date.now();
        this.recordError(entry, error.message, "reply");
        throw error;
      }
    }

    if (lastError) throw lastError;
  }

  private async waitForBackoff(entry: ChannelEntry): Promise<void> {
    if (!entry.backoffUntil) return;
    const waitMs = entry.backoffUntil - Date.now();
    if (waitMs > 0) {
      await this.config.sleep(waitMs);
    }
  }

  private computeBackoffMs(error: Error, attempt: number): number {
    const retryAfter = this.parseRetryAfterMs(error);
    if (retryAfter != null) return retryAfter;

    const exp = Math.min(
      this.config.replyBackoffMaxMs,
      this.config.replyBackoffMs * Math.pow(2, attempt),
    );
    if (!this.config.replyJitter) return exp;
    const factor = 0.8 + Math.random() * 0.4;
    return Math.round(exp * factor);
  }

  private parseRetryAfterMs(error: Error): number | null {
    const maybeRetryAfter = (error as Error & { retryAfterMs?: number }).retryAfterMs;
    if (typeof maybeRetryAfter === "number" && maybeRetryAfter >= 0) return maybeRetryAfter;

    const message = error.message.toLowerCase();
    const secondsMatch = message.match(/retry after\s+(\d+)\s*s/);
    if (secondsMatch) return Number(secondsMatch[1]) * 1000;
    const msMatch = message.match(/retry after\s+(\d+)\s*ms/);
    if (msMatch) return Number(msMatch[1]);
    return null;
  }

  private isRetryableReplyError(error: Error): boolean {
    const message = error.message.toLowerCase();
    return [
      "429",
      "rate limit",
      "too many requests",
      "timeout",
      "timed out",
      "temporarily unavailable",
      "econnreset",
      "eai_again",
      "socket hang up",
      "503",
      "502",
      "504",
      "network",
    ].some((token) => message.includes(token));
  }

  private getHealth(entry: ChannelEntry): ChannelHealthState {
    if (!entry.adapter.isConnected()) return "stopped";
    if (entry.lastError || entry.consecutiveFailures > 0) return "degraded";
    return "healthy";
  }

  private recordError(entry: ChannelEntry, message: string, phase: ChannelErrorInfo["phase"]): void {
    entry.lastError = message;
    if (phase === "reply") {
      entry.lastFailureAt = Date.now();
    }
    this.pushRecentError(entry, {
      message,
      at: Date.now(),
      phase,
    });
  }

  private pushRecentError(entry: ChannelEntry, error: ChannelErrorInfo): void {
    entry.recentErrors.unshift(error);
    if (entry.recentErrors.length > this.config.recentErrorLimit) {
      entry.recentErrors.length = this.config.recentErrorLimit;
    }
  }

  /** Get all registered channel IDs. */
  getChannelIds(): string[] {
    return Array.from(this.channels.keys());
  }

  /** Number of registered channels. */
  get size(): number {
    return this.channels.size;
  }
}
