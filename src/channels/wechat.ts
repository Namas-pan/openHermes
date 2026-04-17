/** WeChat Official Account adapter — via WeChat MP API.
 *
 * Supports message verification, event handling, and auto-reply.
 * Real deployments use a public URL for webhook callbacks.
 */

import { createHash } from "node:crypto";
import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface WeChatConfig {
  appId: string;
  appSecret: string;
  token: string;
  encodingAesKey?: string;
}

export class WeChatAdapter extends BaseChannelAdapter {
  readonly platform = "wechat";
  private config: WeChatConfig;
  private accessToken: string | null = null;
  private tokenExpiry = 0;

  constructor(config: WeChatConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `wechat-${config.appId}`;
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
    const openid = originalMessage.metadata?.from as string;
    if (!openid) return;
    await this.ensureToken();
    await fetch(`https://api.weixin.qq.com/cgi-bin/message/custom/send?access_token=${this.accessToken}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        touser: openid,
        msgtype: "text",
        text: { content: reply.content },
      }),
    });
  }

  /** Verify WeChat server signature. */
  verifySignature(signature: string, timestamp: string, nonce: string): boolean {
    const arr = [this.config.token, timestamp, nonce].sort();
    const hash = createHash("sha1").update(arr.join("")).digest("hex");
    return hash === signature;
  }

  /** Parse incoming XML message from WeChat. */
  handleIncomingXml(xml: string): ChannelMessage | null {
    const getField = (tag: string) => {
      const m = xml.match(new RegExp(`<${tag}><!\\[CDATA\\[(.*?)\\]\\]></${tag}>`))
        ?? xml.match(new RegExp(`<${tag}>(.*?)</${tag}>`));
      return m?.[1] ?? "";
    };

    const msgType = getField("MsgType");
    if (msgType !== "text" && msgType !== "voice") return null;

    const content = getField("Content") || getField("Recognition") || "";
    if (!content) return null;

    return {
      id: getField("MsgId") || `wx_${Date.now()}`,
      userId: getField("FromUserName"),
      content,
      metadata: {
        from: getField("FromUserName"),
        to: getField("ToUserName"),
        msgType,
        channelId: this.id,
      },
      timestamp: new Date(parseInt(getField("CreateTime")) * 1000),
    };
  }

  /** Generate auto-reply XML for WeChat (responds within 5 seconds). */
  static formatReplyXml(toUser: string, fromUser: string, content: string): string {
    return `<xml>
  <ToUserName><![CDATA[${toUser}]]></ToUserName>
  <FromUserName><![CDATA[${fromUser}]]></FromUserName>
  <CreateTime>${Math.floor(Date.now() / 1000)}</CreateTime>
  <MsgType><![CDATA[text]]></MsgType>
  <Content><![CDATA[${content}]]></Content>
</xml>`;
  }

  private async refreshToken(): Promise<void> {
    const res = await fetch(
      `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${this.config.appId}&secret=${this.config.appSecret}`,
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
