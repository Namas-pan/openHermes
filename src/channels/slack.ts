/** Slack adapter — Bolt-like message handling via RTM/Web API.
 *
 * Uses Slack Web API for posting messages and Socket Mode for receiving.
 * Falls back to polling events endpoint.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface SlackConfig {
  botToken: string;
  appToken?: string;
  signingSecret?: string;
  pollInterval?: number;
}

export class SlackAdapter extends BaseChannelAdapter {
  readonly platform = "slack";
  private config: SlackConfig;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private oldestTs: string = "0";

  constructor(config: SlackConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `slack-${Date.now().toString(36)}`;
  }

  private _id: string;
  get id(): string { return this._id; }

  async start(handler: ChannelEventHandler): Promise<void> {
    this.handler = handler;

    // Verify token
    const auth = await this.apiCall("auth.test");
    if (!auth.ok) throw new Error("Invalid Slack bot token");

    this.connected = true;
    this.emit({ type: "connected" });

    const interval = this.config.pollInterval ?? 3000;
    this.pollTimer = setInterval(() => this.poll(), interval);
  }

  async stop(): Promise<void> {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.connected = false;
    this.emit({ type: "disconnected" });
  }

  async reply(originalMessage: ChannelMessage, reply: ChannelReply): Promise<void> {
    const channel = originalMessage.metadata?.channel as string;
    if (!channel) return;
    const result = await this.apiCall("chat.postMessage", "POST", {
      channel,
      text: reply.content,
      thread_ts: originalMessage.metadata?.threadTs as string | undefined,
    });
    if (!result.ok) {
      throw new Error(`Slack reply failed: ${result.error ?? "unknown error"}`);
    }
  }

  private async poll(): Promise<void> {
    try {
      const result = await this.apiCall(`conversations.history?oldest=${this.oldestTs}&limit=5&types=message`);

      if (!result.ok || !result.messages?.length) return;

      for (const msg of result.messages.reverse()) {
        if (msg.bot_id || msg.subtype) continue;
        this.oldestTs = msg.ts;

        const channelMsg: ChannelMessage = {
          id: msg.ts,
          userId: msg.user ?? "unknown",
          content: msg.text,
          metadata: {
            channel: result.channel ?? (this.handler as any)?._lastChannel,
            threadTs: msg.thread_ts,
            channelId: this.id,
          },
          timestamp: new Date(parseFloat(msg.ts) * 1000),
        };
        this.emit({ type: "message", message: channelMsg });
      }
    } catch (err) {
      this.emit({ type: "error", error: err as Error });
    }
  }

  private async apiCall(method: string, httpMethod: string = "GET", body?: unknown): Promise<any> {
    const isGet = httpMethod === "GET";
    const res = await fetch(`https://slack.com/api/${method}`, {
      method: httpMethod,
      headers: {
        Authorization: `Bearer ${this.config.botToken}`,
        "Content-Type": "application/json",
      },
      body: isGet ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` })) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        error: typeof data.error === "string" ? data.error : `HTTP ${res.status}`,
      };
    }
    return data;
  }
}
