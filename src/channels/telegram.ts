/** Telegram channel adapter — Bot API polling implementation. */

import { BaseChannelAdapter } from "./base.js";
import type { ChannelConfig, ChannelEventHandler, ChannelMessage, ChannelReply } from "./base.js";

export interface TelegramConfig extends ChannelConfig {
  options?: {
    /** Telegram Bot API token */
    botToken: string;
    /** Polling interval in ms (default 1000) */
    pollInterval?: number;
    /** API base URL (default: https://api.telegram.org) */
    apiUrl?: string;
  };
}

interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number; first_name?: string; username?: string };
    chat: { id: number; type: string };
    text?: string;
    date: number;
  };
}

interface TelegramApiResponse {
  ok: boolean;
  result?: unknown;
  description?: string;
}

export class TelegramAdapter extends BaseChannelAdapter {
  readonly id: string;
  readonly platform = "telegram";

  private botToken: string;
  private pollInterval: number;
  private apiUrl: string;
  private lastUpdateId = 0;
  private polling = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(config: TelegramConfig) {
    super();
    this.id = config.channelId;
    this.botToken = config.options?.botToken ?? "";
    this.pollInterval = config.options?.pollInterval ?? 1000;
    this.apiUrl = config.options?.apiUrl ?? "https://api.telegram.org";
  }

  async start(handler: ChannelEventHandler): Promise<void> {
    this.handler = handler;

    // Verify bot token
    const me = await this.apiRequest("getMe");
    if (!me.ok) {
      throw new Error(`Telegram bot authentication failed: ${me.description ?? "unknown error"}`);
    }

    this.connected = true;
    this.polling = true;
    this.emit({ type: "connected" });

    // Start polling
    this.pollLoop();
  }

  async stop(): Promise<void> {
    this.polling = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.connected = false;
    this.emit({ type: "disconnected" });
  }

  async reply(originalMessage: ChannelMessage, reply: ChannelReply): Promise<void> {
    const chatId = originalMessage.metadata?.chatId;
    if (!chatId || typeof chatId !== "number") return;

    const result = await this.apiRequest("sendMessage", {
      chat_id: chatId,
      text: reply.content,
      parse_mode: "Markdown",
    });
    if (!result.ok) {
      throw new Error(`Telegram reply failed: ${result.description ?? "unknown error"}`);
    }
  }

  private pollLoop(): void {
    this.pollTimer = setInterval(async () => {
      if (!this.polling) return;

      try {
        const updates = await this.getUpdates();
        for (const update of updates) {
          this.lastUpdateId = update.update_id + 1;
          this.handleUpdate(update);
        }
      } catch (err) {
        this.emit({
          type: "error",
          error: err instanceof Error ? err : new Error(String(err)),
        });
      }
    }, this.pollInterval);
  }

  private async getUpdates(): Promise<TelegramUpdate[]> {
    const res = await this.apiRequest("getUpdates", {
      offset: this.lastUpdateId,
      timeout: 0,
      limit: 10,
    });
    return (res.result as TelegramUpdate[]) ?? [];
  }

  private handleUpdate(update: TelegramUpdate): void {
    const msg = update.message;
    if (!msg?.text) return;

    const channelMsg: ChannelMessage = {
      id: String(msg.message_id),
      userId: String(msg.from?.id ?? "unknown"),
      username: msg.from?.username ?? msg.from?.first_name,
      content: msg.text,
      metadata: { chatId: msg.chat.id, chatType: msg.chat.type },
      timestamp: new Date(msg.date * 1000),
    };

    this.emit({ type: "message", message: channelMsg });
  }

  private async apiRequest(method: string, body?: Record<string, unknown>): Promise<TelegramApiResponse> {
    const url = `${this.apiUrl}/bot${this.botToken}/${method}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({
      ok: false,
      description: `HTTP ${res.status}`,
    })) as TelegramApiResponse;
    if (!res.ok) {
      return {
        ok: false,
        description: data.description ?? `HTTP ${res.status}`,
      };
    }
    return data;
  }
}
