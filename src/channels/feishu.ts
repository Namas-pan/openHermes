/** Feishu (飞书) adapter — via Feishu Open API.
 *
 * Supports bot message receiving and sending via Feishu Open Platform.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface FeishuConfig {
  appId: string;
  appSecret: string;
  verificationToken?: string;
  encryptKey?: string;
}

export class FeishuAdapter extends BaseChannelAdapter {
  readonly platform = "feishu";
  private config: FeishuConfig;
  private tenantAccessToken: string | null = null;
  private tokenExpiry = 0;

  constructor(config: FeishuConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `feishu-${config.appId}`;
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
    const chatId = originalMessage.metadata?.chatId as string;
    const msgType = originalMessage.metadata?.chatType as string;

    if (msgType === "p2p") {
      // Direct message
      await fetch("https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=open_id", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.tenantAccessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          receive_id: originalMessage.userId,
          msg_type: "text",
          content: JSON.stringify({ text: reply.content }),
        }),
      });
    } else if (chatId) {
      // Group message
      await fetch(`https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=chat_id`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.tenantAccessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          receive_id: chatId,
          msg_type: "text",
          content: JSON.stringify({ text: reply.content }),
        }),
      });
    }
  }

  /** Process incoming Feishu event callback. */
  handleEvent(event: any): ChannelMessage | null {
    const msg = event?.event?.message;
    if (!msg) return null;

    let content = "";
    try {
      const parsed = JSON.parse(msg.content ?? "{}");
      content = parsed.text ?? "";
    } catch {
      content = msg.content ?? "";
    }
    if (!content) return null;

    return {
      id: msg.message_id ?? `fs_${Date.now()}`,
      userId: msg.sender?.sender_id?.open_id ?? msg.sender?.sender_id?.user_id ?? "unknown",
      username: msg.sender?.sender_id?.name,
      content,
      metadata: {
        chatId: msg.chat_id,
        chatType: msg.chat_type,
        channelId: this.id,
      },
      timestamp: new Date(parseInt(msg.create_time) || Date.now()),
    };
  }

  private async refreshToken(): Promise<void> {
    const res = await fetch("https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        app_id: this.config.appId,
        app_secret: this.config.appSecret,
      }),
    });
    const data = await res.json() as any;
    if (data.tenant_access_token) {
      this.tenantAccessToken = data.tenant_access_token;
      this.tokenExpiry = Date.now() + (data.expire ?? 7200) * 1000 - 60000;
    }
  }

  private async ensureToken(): Promise<void> {
    if (!this.tenantAccessToken || Date.now() >= this.tokenExpiry) {
      await this.refreshToken();
    }
  }
}
