/** HTTP Webhook channel — receives external POST callbacks, runs agent, returns reply.
 *
 * Validates optional secret, translates body → ChannelMessage → Agent → ChannelReply.
 */

import type { ChannelMessage, ChannelReply, ChannelAdapter, ChannelEventHandler, ChannelConfig } from "./base.js";
import { log } from "../utils/logger.js";

export interface WebhookConfig extends ChannelConfig {
  secret?: string;
}

export class WebhookChannel implements ChannelAdapter {
  readonly id: string;
  readonly platform = "webhook";
  private config: WebhookConfig;
  private handler: ChannelEventHandler | null = null;
  private connected = false;

  constructor(config: WebhookConfig) {
    this.id = config.channelId;
    this.config = config;
  }

  async start(handler: ChannelEventHandler): Promise<void> {
    this.handler = handler;
    this.connected = true;
    handler({ type: "connected" });
    log.info(`Webhook channel "${this.id}" started`);
  }

  async stop(): Promise<void> {
    this.connected = false;
    this.handler?.({ type: "disconnected" });
    log.info(`Webhook channel "${this.id}" stopped`);
  }

  async reply(_original: ChannelMessage, _reply: ChannelReply): Promise<void> {
    // Webhook replies are returned synchronously via HTTP response, not pushed
  }

  isConnected(): boolean {
    return this.connected;
  }

  /** Validate and process an incoming webhook request. */
  validateSecret(secret?: string): boolean {
    if (!this.config.options?.secret) return true;
    return this.config.options.secret === secret;
  }

  /** Convert a webhook POST body to a ChannelMessage. */
  toMessage(body: { userId?: string; content?: string; metadata?: Record<string, unknown> }): ChannelMessage {
    return {
      id: `wh-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      userId: body.userId ?? "anonymous",
      content: body.content ?? "",
      metadata: body.metadata,
      timestamp: new Date(),
    };
  }
}
