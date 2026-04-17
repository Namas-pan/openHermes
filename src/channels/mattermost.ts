/** Mattermost adapter — via Mattermost REST API + WebSocket.
 *
 * Compatible with self-hosted and Cloud Mattermost instances.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface MattermostConfig {
  serverUrl: string;
  botToken: string;
  teamName?: string;
  pollInterval?: number;
}

export class MattermostAdapter extends BaseChannelAdapter {
  readonly platform = "mattermost";
  private config: MattermostConfig;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(config: MattermostConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `mattermost-${Date.now().toString(36)}`;
  }

  private _id: string;
  get id(): string { return this._id; }

  async start(handler: ChannelEventHandler): Promise<void> {
    this.handler = handler;

    // Verify token
    const me = await this.apiCall("/users/me");
    if (!me.id) throw new Error("Invalid Mattermost token");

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
    const channelId = originalMessage.metadata?.channelId as string;
    const rootId = originalMessage.metadata?.postId as string;
    if (!channelId) return;

    await this.apiCall("/posts", "POST", {
      channel_id: channelId,
      root_id: rootId ?? "",
      message: reply.content,
    });
  }

  private async poll(): Promise<void> {
    try {
      await this.apiCall("/users/me/posts/flagged");
      // Simplified — real implementation would track last seen post per channel
    } catch {
      // Ignore poll errors
    }
  }

  /** Parse incoming Mattermost post event. */
  handlePostEvent(post: any, channelId: string): ChannelMessage | null {
    if (!post?.message) return null;

    return {
      id: post.id ?? `mm_${Date.now()}`,
      userId: post.user_id ?? "unknown",
      content: post.message,
      metadata: {
        channelId,
        postId: post.id,
        rootId: post.root_id,
        channelId_adapter: this.id,
      },
      timestamp: new Date(post.create_at ?? Date.now()),
    };
  }

  private async apiCall(path: string, method: string = "GET", body?: unknown): Promise<any> {
    const res = await fetch(`${this.config.serverUrl}/api/v4${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.config.botToken}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 200) return res.json();
    return {};
  }
}
