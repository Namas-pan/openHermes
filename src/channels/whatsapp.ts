/** WhatsApp Business adapter — via Meta Cloud API or Twilio WhatsApp.
 *
 * Supports both Meta Cloud API and Twilio as transport.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface WhatsAppConfig {
  provider: "meta" | "twilio";
  /** Meta: permanent access token; Twilio: account SID */
  accessToken: string;
  /** Meta: phone number ID; Twilio: auth token */
  phone_number_id?: string;
  /** Meta: WhatsApp Business Account ID */
  businessAccountId?: string;
  /** Twilio-specific */
  twilioFromNumber?: string;
  verifyToken?: string;
  pollInterval?: number;
}

export class WhatsAppAdapter extends BaseChannelAdapter {
  readonly platform = "whatsapp";
  private config: WhatsAppConfig;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(config: WhatsAppConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `whatsapp-${Date.now().toString(36)}`;
  }

  private _id: string;
  get id(): string { return this._id; }

  async start(handler: ChannelEventHandler): Promise<void> {
    this.handler = handler;
    this.connected = true;
    this.emit({ type: "connected" });

    // Polling for inbound messages (Meta Cloud API doesn't support true polling,
    // this is mainly for Twilio message fetch; real deployments use webhooks)
    const interval = this.config.pollInterval ?? 5000;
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
    const to = originalMessage.metadata?.from as string ?? originalMessage.userId;

    if (this.config.provider === "meta") {
      await this.metaSend(to, reply.content);
    } else {
      await this.twilioSend(to, reply.content);
    }
  }

  /** Process an incoming webhook payload. */
  handleWebhook(payload: any): ChannelMessage | null {
    if (this.config.provider === "meta") {
      const entry = payload?.entry?.[0]?.changes?.[0]?.value;
      const msg = entry?.messages?.[0];
      if (!msg) return null;
      return {
        id: msg.id,
        userId: msg.from,
        username: entry?.contacts?.[0]?.profile?.name,
        content: msg.text?.body ?? msg.interactive?.button_reply?.title ?? "",
        metadata: { from: msg.from, channelId: this.id, timestamp: msg.timestamp },
        timestamp: new Date(parseInt(msg.timestamp) * 1000),
      };
    }

    // Twilio
    return {
      id: payload.MessageSid ?? `wa_${Date.now()}`,
      userId: payload.From ?? "unknown",
      content: payload.Body ?? "",
      metadata: { from: payload.From, to: payload.To, channelId: this.id },
      timestamp: new Date(),
    };
  }

  private async metaSend(to: string, text: string): Promise<void> {
    const res = await fetch(`https://graph.facebook.com/v18.0/${this.config.phone_number_id}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { body: text },
      }),
    });
    if (!res.ok) {
      throw new Error(`WhatsApp Meta reply failed: HTTP ${res.status}`);
    }
  }

  private async twilioSend(to: string, text: string): Promise<void> {
    const from = this.config.twilioFromNumber;
    const sid = this.config.accessToken ?? "";
    const authToken = this.config.phone_number_id ?? "";
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${authToken}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ From: `whatsapp:${from}`, To: `whatsapp:${to}`, Body: text }),
    });
    if (!res.ok) {
      throw new Error(`WhatsApp Twilio reply failed: HTTP ${res.status}`);
    }
  }

  private async poll(): Promise<void> {
    // Placeholder — real WhatsApp uses webhooks, not polling
  }
}
