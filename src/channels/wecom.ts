/** WeCom (企业微信) adapter — via WeCom API.
 *
 * Supports internal app messages and external customer service.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface WeComConfig {
  corpId: string;
  agentId: string;
  secret: string;
  token?: string;
  encodingAesKey?: string;
}

export class WeComAdapter extends BaseChannelAdapter {
  readonly platform = "wecom";
  private config: WeComConfig;
  private accessToken: string | null = null;
  private tokenExpiry = 0;

  constructor(config: WeComConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `wecom-${config.corpId}`;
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
    const userId = originalMessage.metadata?.from as string;
    if (!userId) return;

    await fetch(`https://qyapi.weixin.qq.com/cgi-bin/message/send?access_token=${this.accessToken}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        touser: userId,
        msgtype: "text",
        agentid: parseInt(this.config.agentId),
        text: { content: reply.content },
      }),
    });
  }

  /** Parse callback XML from WeCom. */
  handleCallback(xml: string): ChannelMessage | null {
    const getField = (tag: string) => {
      const m = xml.match(new RegExp(`<${tag}><!\\[CDATA\\[(.*?)\\]\\]></${tag}>`))
        ?? xml.match(new RegExp(`<${tag}>(.*?)</${tag}>`));
      return m?.[1] ?? "";
    };

    const content = getField("Content");
    if (!content) return null;

    return {
      id: getField("MsgId") || `wc_${Date.now()}`,
      userId: getField("FromUserName"),
      content,
      metadata: {
        from: getField("FromUserName"),
        to: getField("ToUserName"),
        agentId: this.config.agentId,
        channelId: this.id,
      },
      timestamp: new Date(parseInt(getField("CreateTime")) * 1000 || Date.now()),
    };
  }

  private async refreshToken(): Promise<void> {
    const res = await fetch(
      `https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=${this.config.corpId}&corpsecret=${this.config.secret}`,
    );
    const data = await res.json() as any;
    if (data.access_token) {
      this.accessToken = data.access_token;
      this.tokenExpiry = Date.now() + (data.expires_in ?? 7200) * 1000 - 60000;
    }
  }

  private async ensureToken(): Promise<void> {
    if (!this.accessToken || Date.now() >= this.tokenExpiry) {
      await this.refreshToken();
    }
  }
}
