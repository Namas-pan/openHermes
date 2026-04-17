/** LINE Messaging API adapter.
 *
 * Uses LINE Messaging API for receiving (webhook) and sending (push/reply).
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface LineConfig {
  channelAccessToken: string;
  channelSecret: string;
}

export class LineAdapter extends BaseChannelAdapter {
  readonly platform = "line";
  private config: LineConfig;

  constructor(config: LineConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `line-${Date.now().toString(36)}`;
  }

  private _id: string;
  get id(): string { return this._id; }

  async start(handler: ChannelEventHandler): Promise<void> {
    this.handler = handler;
    this.connected = true;
    this.emit({ type: "connected" });
  }

  async stop(): Promise<void> {
    this.connected = false;
    this.emit({ type: "disconnected" });
  }

  async reply(originalMessage: ChannelMessage, reply: ChannelReply): Promise<void> {
    const replyToken = originalMessage.metadata?.replyToken as string;
    if (replyToken) {
      // Use reply API (must respond within 30 seconds)
      await fetch("https://api.line.me/v2/bot/message/reply", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.channelAccessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          replyToken,
          messages: [{ type: "text", text: reply.content }],
        }),
      });
    } else {
      // Use push API for delayed replies
      await fetch("https://api.line.me/v2/bot/message/push", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.channelAccessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          to: originalMessage.userId,
          messages: [{ type: "text", text: reply.content }],
        }),
      });
    }
  }

  /** Parse LINE webhook event. */
  handleWebhookEvent(event: any): ChannelMessage | null {
    if (event.type !== "message" || event.message?.type !== "text") return null;

    return {
      id: event.message.id,
      userId: event.source?.userId ?? "unknown",
      content: event.message.text,
      metadata: {
        replyToken: event.replyToken,
        groupId: event.source?.groupId,
        roomId: event.source?.roomId,
        channelId: this.id,
      },
      timestamp: new Date(event.timestamp),
    };
  }
}
