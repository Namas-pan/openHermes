/** Microsoft Teams adapter — via Bot Framework / Graph API.
 *
 * Uses Microsoft Bot Framework for receiving and sending messages in Teams.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface TeamsConfig {
  appId: string;
  appPassword: string;
  tenantId?: string;
}

export class TeamsAdapter extends BaseChannelAdapter {
  readonly platform = "teams";
  private config: TeamsConfig;
  private accessToken: string | null = null;
  private tokenExpiry = 0;

  constructor(config: TeamsConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `teams-${config.appId}`;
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
    const serviceUrl = originalMessage.metadata?.serviceUrl as string;
    const conversationId = originalMessage.metadata?.conversationId as string;
    if (!serviceUrl || !conversationId) return;

    await this.ensureToken();
    await fetch(`${serviceUrl}/v3/conversations/${encodeURIComponent(conversationId)}/activities/${Date.now()}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        type: "message",
        text: reply.content,
      }),
    });
  }

  /** Parse incoming Bot Framework Activity. */
  handleActivity(activity: any): ChannelMessage | null {
    if (activity.type !== "message" || !activity.text) return null;

    return {
      id: activity.id ?? `teams_${Date.now()}`,
      userId: activity.from?.id ?? "unknown",
      username: activity.from?.name,
      content: activity.text,
      metadata: {
        serviceUrl: activity.serviceUrl,
        conversationId: activity.conversation?.id,
        channelId: activity.channelId,
        tenantId: activity.channelData?.tenant?.id,
        channelId_adapter: this.id,
      },
      timestamp: new Date(activity.timestamp ?? Date.now()),
    };
  }

  private async refreshToken(): Promise<void> {
    const params = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: this.config.appId,
      client_secret: this.config.appPassword,
      scope: "https://api.botframework.com/.default",
    });

    const res = await fetch("https://login.microsoftonline.com/botframework.com/oauth2/v2.0/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });

    const data = await res.json() as any;
    if (data.access_token) {
      this.accessToken = data.access_token;
      this.tokenExpiry = Date.now() + (data.expires_in ?? 3600) * 1000 - 60000;
    }
  }

  private async ensureToken(): Promise<void> {
    if (!this.accessToken || Date.now() >= this.tokenExpiry) {
      await this.refreshToken();
    }
  }
}
