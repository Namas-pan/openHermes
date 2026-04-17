/** Email adapter — via SMTP (send) and IMAP (receive).
 *
 * Polls IMAP inbox for new messages and sends replies via SMTP.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface EmailConfig {
  imap: { host: string; port?: number; user: string; pass: string; tls?: boolean };
  smtp: { host: string; port?: number; user: string; pass: string; tls?: boolean };
  pollInterval?: number;
  fromAddress: string;
}

export class EmailAdapter extends BaseChannelAdapter {
  readonly platform = "email";
  private config: EmailConfig;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(config: EmailConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `email-${config.imap.user}`;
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
    const to = originalMessage.metadata?.from as string;
    const subject = originalMessage.metadata?.subject as string;
    if (!to) return;

    const { host, port, user, pass } = this.config.smtp;
    // Dynamic import — nodemailer is an optional dependency
    // @ts-expect-error — optional dependency
    const nodemailer = await import("nodemailer") as any;
    const transporter = nodemailer.default?.createTransport?.({
      host, port: port ?? 587, secure: port === 465,
      auth: { user, pass },
    }) ?? nodemailer.createTransport?.({
      host, port: port ?? 587, secure: port === 465,
      auth: { user, pass },
    });

    await transporter.sendMail({
      from: this.config.fromAddress,
      to,
      subject: subject?.startsWith("Re:") ? subject : `Re: ${subject ?? "Your message"}`,
      text: reply.content,
    });
  }

  private async poll(): Promise<void> {
    try {
      const { host, port, user, pass, tls } = this.config.imap;
      // @ts-expect-error — optional dependency
      const { ImapFlow } = await import("imapflow") as any;

      const client = new ImapFlow({
        host, port: port ?? 993, secure: tls !== false,
        auth: { user, pass },
        logger: false as any,
      });

      await client.connect();
      const lock = await client.getMailboxLock("INBOX");

      try {
        const messages = client.fetch({ seen: false }, { source: true, envelope: true });
        for await (const msg of messages) {
          const envelope = msg.envelope;
          const from = envelope.from?.[0]?.address;
          if (!from) continue;

          const channelMsg: ChannelMessage = {
            id: envelope.messageId ?? `email_${Date.now()}`,
            userId: from,
            username: envelope.from?.[0]?.name,
            content: this.extractText(msg.source) ?? envelope.subject ?? "",
            metadata: {
              from,
              subject: envelope.subject,
              channelId: this.id,
            },
            timestamp: new Date(envelope.date ?? Date.now()),
          };
          this.emit({ type: "message", message: channelMsg });
        }
      } finally {
        lock.release();
        await client.logout();
      }
    } catch (err) {
      // IMAP connection failures are common — don't spam errors
    }
  }

  private extractText(source: any): string | null {
    if (typeof source === "string") {
      // Strip HTML tags, get plain text
      return source.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 2000);
    }
    return null;
  }
}
