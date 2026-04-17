/** Rocket.Chat adapter — via Rocket.Chat REST API.
 *
 * Compatible with self-hosted Rocket.Chat instances.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface RocketChatConfig {
  serverUrl: string;
  userId: string;
  authToken: string;
  pollInterval?: number;
}

export class RocketChatAdapter extends BaseChannelAdapter {
  readonly platform = "rocketchat";
  private config: RocketChatConfig;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private lastTs: string = new Date(0).toISOString();

  constructor(config: RocketChatConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `rocketchat-${config.userId}`;
  }

  private _id: string;
  get id(): string { return this._id; }

  async start(handler: ChannelEventHandler): Promise<void> {
    this.handler = handler;

    // Verify credentials
    const me = await this.apiCall("/me");
    if (!me._id) throw new Error("Invalid Rocket.Chat credentials");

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
    const roomId = originalMessage.metadata?.roomId as string;
    if (!roomId) return;

    await this.apiCall("/chat.postMessage", "POST", {
      roomId,
      text: reply.content,
    });
  }

  private async poll(): Promise<void> {
    try {
      const result = await this.apiCall(`/chat.syncMessages?lastTs=${this.lastTs}`);
      if (!result?.messages) return;

      for (const msg of result.messages) {
        if (msg.u?.username === this.config.userId) continue;
        this.lastTs = msg.ts;

        const channelMsg: ChannelMessage = {
          id: msg._id,
          userId: msg.u?._id ?? "unknown",
          username: msg.u?.username,
          content: msg.msg,
          metadata: { roomId: msg.rid, channelId: this.id },
          timestamp: new Date(msg.ts?.$date ?? msg.ts),
        };
        this.emit({ type: "message", message: channelMsg });
      }
    } catch {
      // Ignore poll errors
    }
  }

  private async apiCall(path: string, method: string = "GET", body?: unknown): Promise<any> {
    const res = await fetch(`${this.config.serverUrl}/api/v1${path}`, {
      method,
      headers: {
        "X-User-Id": this.config.userId,
        "X-Auth-Token": this.config.authToken,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return res.json();
    return {};
  }
}
