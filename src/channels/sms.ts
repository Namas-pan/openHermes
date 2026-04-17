/** SMS adapter — via Twilio SMS API.
 *
 * Sends and receives SMS messages using Twilio.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface SmsConfig {
  provider: "twilio" | "vonage" | "aws-sns";
  accountSid: string;
  authToken: string;
  fromNumber: string;
}

export class SmsAdapter extends BaseChannelAdapter {
  readonly platform = "sms";
  private config: SmsConfig;

  constructor(config: SmsConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `sms-${config.fromNumber}`;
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
    const to = originalMessage.metadata?.from as string ?? originalMessage.userId;

    if (this.config.provider === "twilio") {
      await fetch(`https://api.twilio.com/2010-04-01/Accounts/${this.config.accountSid}/Messages.json`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${this.config.accountSid}:${this.config.authToken}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          From: this.config.fromNumber,
          To: to,
          Body: reply.content,
        }),
      });
    }
  }

  /** Parse incoming Twilio webhook payload. */
  handleWebhook(payload: any): ChannelMessage {
    return {
      id: payload.MessageSid ?? `sms_${Date.now()}`,
      userId: payload.From ?? "unknown",
      content: payload.Body ?? "",
      metadata: {
        from: payload.From,
        to: payload.To,
        countryCode: payload.FromCountry,
        channelId: this.id,
      },
      timestamp: new Date(),
    };
  }
}
