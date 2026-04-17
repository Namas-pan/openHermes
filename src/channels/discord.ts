/** Discord Bot adapter — Gateway Intents + REST API.
 *
 * Uses Discord Bot API v10 for receiving messages via polling and sending replies.
 * For production, use WebSocket gateway with proper intents.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface DiscordConfig {
  botToken: string;
  applicationId?: string;
  guildId?: string;
  pollInterval?: number;
}

export class DiscordAdapter extends BaseChannelAdapter {
  readonly platform = "discord";
  private config: DiscordConfig;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private lastMessageId: string | null = null;

  constructor(config: DiscordConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `discord-${Date.now().toString(36)}`;
  }

  private _id: string;
  get id(): string { return this._id; }

  async start(handler: ChannelEventHandler): Promise<void> {
    this.handler = handler;

    // Verify bot token
    const me = await this.apiCall("/users/@me", "GET");
    if (!me.id) throw new Error("Invalid Discord bot token");

    this.connected = true;
    this.emit({ type: "connected" });

    const interval = this.config.pollInterval ?? 2000;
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
    const channelId = originalMessage.metadata?.channelId as string;
    if (!channelId) return;
    await this.apiCall(`/channels/${channelId}/messages`, "POST", {
      content: reply.content,
    });
  }

  private async poll(): Promise<void> {
    try {
      const params = new URLSearchParams({ limit: "10" });
      if (this.lastMessageId) params.set("after", this.lastMessageId);

      const endpoint = this.config.guildId
        ? `/guilds/${this.config.guildId}/messages?${params}`
        : null;

      // Fallback: poll channel messages if we know the channel
      if (!endpoint) return;

      const messages = await this.apiCall(endpoint, "GET");
      if (!Array.isArray(messages) || messages.length === 0) return;

      // Process oldest first
      for (const msg of messages.reverse()) {
        if (msg.author?.bot) continue;
        this.lastMessageId = msg.id;

        const channelMsg: ChannelMessage = {
          id: msg.id,
          userId: msg.author?.id ?? "unknown",
          username: msg.author?.username,
          content: msg.content,
          metadata: { channelId: msg.channel_id, guildId: msg.guild_id, channelId_adapter: this.id },
          timestamp: new Date(msg.timestamp),
        };
        this.emit({ type: "message", message: channelMsg });
      }
    } catch (err) {
      this.emit({ type: "error", error: err as Error });
    }
  }

  private async apiCall(path: string, method: string, body?: unknown): Promise<any> {
    const res = await fetch(`https://discord.com/api/v10${path}`, {
      method,
      headers: {
        Authorization: `Bot ${this.config.botToken}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok && res.status !== 204) {
      const text = await res.text();
      throw new Error(`Discord API ${res.status}: ${text}`);
    }
    if (res.status === 204) return {};
    return res.json();
  }
}
