/** Google Chat adapter — via Google Chat API (service account).
 *
 * Uses Google Chat API with service account authentication.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface GoogleChatConfig {
  serviceAccountJson?: string;
  projectId?: string;
  webhookUrl?: string;
}

export class GoogleChatAdapter extends BaseChannelAdapter {
  readonly platform = "google-chat";
  private config: GoogleChatConfig;
  private accessToken: string | null = null;

  constructor(config: GoogleChatConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `gchat-${Date.now().toString(36)}`;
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
    const spaceName = originalMessage.metadata?.spaceName as string;
    const threadName = originalMessage.metadata?.threadName as string;

    if (this.config.webhookUrl) {
      await fetch(this.config.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: reply.content }),
      });
    } else if (spaceName && this.accessToken) {
      await fetch(`https://chat.googleapis.com/v1/${spaceName}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: reply.content,
          thread: threadName ? { name: threadName } : undefined,
        }),
      });
    }
  }

  /** Parse incoming Google Chat event. */
  handleEvent(event: any): ChannelMessage | null {
    const message = event?.message;
    if (!message?.argumentText) return null;

    return {
      id: message.name ?? `gc_${Date.now()}`,
      userId: message.sender?.name ?? "unknown",
      username: message.sender?.displayName,
      content: message.argumentText.trim(),
      metadata: {
        spaceName: event?.space?.name,
        threadName: message.thread?.name,
        channelId: this.id,
      },
      timestamp: new Date(message.createTime ?? Date.now()),
    };
  }
}
