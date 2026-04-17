/** Zendesk adapter — via Zendesk API for ticket-based support.
 *
 * Monitors Zendesk tickets and responds as comments.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface ZendeskConfig {
  subdomain: string;
  email: string;
  apiToken: string;
  pollInterval?: number;
}

export class ZendeskAdapter extends BaseChannelAdapter {
  readonly platform = "zendesk";
  private config: ZendeskConfig;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private lastPollTime: string = new Date(0).toISOString();

  constructor(config: ZendeskConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `zendesk-${config.subdomain}`;
  }

  private _id: string;
  get id(): string { return this._id; }

  async start(handler: ChannelEventHandler): Promise<void> {
    this.handler = handler;
    this.connected = true;
    this.emit({ type: "connected" });

    const interval = this.config.pollInterval ?? 10000;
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
    const ticketId = originalMessage.metadata?.ticketId as number;
    if (!ticketId) return;

    await this.apiCall(`/api/v2/tickets/${ticketId}`, "PUT", {
      ticket: {
        comment: {
          body: reply.content,
          author_id: originalMessage.metadata?.agentId,
        },
      },
    });
  }

  private async poll(): Promise<void> {
    try {
      const result = await this.apiCall(
        `/api/v2/incremental/tickets?start_time=${Math.floor(new Date(this.lastPollTime).getTime() / 1000)}`,
      );

      if (!result?.tickets?.length) return;

      for (const ticket of result.tickets) {
        this.lastPollTime = ticket.updated_at;
        if (ticket.status === "closed") continue;

        const msg: ChannelMessage = {
          id: `zd_${ticket.id}`,
          userId: String(ticket.requester_id),
          content: ticket.description ?? ticket.subject ?? "",
          metadata: {
            ticketId: ticket.id,
            subject: ticket.subject,
            status: ticket.status,
            channelId: this.id,
          },
          timestamp: new Date(ticket.created_at),
        };
        this.emit({ type: "message", message: msg });
      }
    } catch {
      // Ignore poll errors
    }
  }

  private async apiCall(path: string, method: string = "GET", body?: unknown): Promise<any> {
    const auth = Buffer.from(`${this.config.email}/token:${this.config.apiToken}`).toString("base64");
    const res = await fetch(`https://${this.config.subdomain}.zendesk.com${path}`, {
      method,
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return res.json();
    return {};
  }
}
