/** DingTalk (钉钉) adapter — via DingTalk Robot/Stream API.
 *
 * Supports robot webhook and Stream API for receiving messages.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface DingTalkConfig {
  client_id: string;
  client_secret: string;
  robotCode?: string;
}

export class DingTalkAdapter extends BaseChannelAdapter {
  readonly platform = "dingtalk";
  private config: DingTalkConfig;
  private accessToken: string | null = null;
  private tokenExpiry = 0;

  constructor(config: DingTalkConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `dingtalk-${config.client_id.slice(0, 8)}`;
  }

  private _id: string;
  get id(): string { return this._id; }

  async start(handler: ChannelEventHandler): Promise<void> {
    this.handler = handler;
    await this.refreshToken();
    this.connected = true;
    this.emit({ type: "connected" });
  }

  async stop(): Promise<void> {
    this.connected = false;
    this.emit({ type: "disconnected" });
  }

  async reply(originalMessage: ChannelMessage, reply: ChannelReply): Promise<void> {
    await this.ensureToken();
    const conversationId = originalMessage.metadata?.conversationId as string;
    if (!conversationId) return;

    await fetch("https://api.dingtalk.com/v1.0/robot/oToMessages/batchSend", {
      method: "POST",
      headers: {
        "x-acs-dingtalk-access-token": this.accessToken!,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        robotCode: this.config.robotCode ?? this.config.client_id,
        userIds: [originalMessage.metadata?.senderId as string],
        msgKey: "sampleText",
        msgParam: JSON.stringify({ content: reply.content }),
      }),
    });
  }

  /** Process incoming Stream API event. */
  handleStreamEvent(event: any): ChannelMessage | null {
    const content = event?.data?.text ?? event?.data?.content ?? "";
    if (!content) return null;

    return {
      id: event?.headers?.eventId ?? `dt_${Date.now()}`,
      userId: event?.data?.senderStaffId ?? event?.data?.senderId ?? "unknown",
      username: event?.data?.senderNick,
      content,
      metadata: {
        conversationId: event?.data?.conversationId,
        senderId: event?.data?.senderStaffId ?? event?.data?.senderId,
        channelId: this.id,
      },
      timestamp: new Date(event?.data?.createAt ?? Date.now()),
    };
  }

  private async refreshToken(): Promise<void> {
    const res = await fetch("https://api.dingtalk.com/v1.0/oauth2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        appKey: this.config.client_id,
        appSecret: this.config.client_secret,
      }),
    });
    const data = await res.json() as any;
    if (data.accessToken) {
      this.accessToken = data.accessToken;
      this.tokenExpiry = Date.now() + (data.expireIn ?? 7200) * 1000 - 60000;
    }
  }

  private async ensureToken(): Promise<void> {
    if (!this.accessToken || Date.now() >= this.tokenExpiry) {
      await this.refreshToken();
    }
  }
}
