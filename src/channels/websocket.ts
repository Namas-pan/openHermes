/** WebSocket adapter — real-time bidirectional communication.
 *
 * Provides a WebSocket server for direct browser/client connections.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface WebSocketConfig {
  port: number;
  path?: string;
}

// Minimal WebSocket type (works with 'ws' package or browser WebSocket)
type WS = any;
interface WSServer {
  on(event: string, handler: (...args: any[]) => void): void;
  close(cb?: () => void): void;
}

export class WebSocketAdapter extends BaseChannelAdapter {
  readonly platform = "websocket";
  private config: WebSocketConfig;
  private wss: WSServer | null = null;
  private clients: Map<string, WS> = new Map();

  constructor(config: WebSocketConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `ws-${config.port}`;
  }

  private _id: string;
  get id(): string { return this._id; }

  async start(handler: ChannelEventHandler): Promise<void> {
    this.handler = handler;

    try {
      const { WebSocketServer } = await import("ws");
      this.wss = new WebSocketServer({ port: this.config.port, path: this.config.path ?? "/" });

      this.wss.on("connection", (ws: WS) => {
        const clientId = `ws_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        this.clients.set(clientId, ws);

        ws.on("message", (data: Buffer) => {
          try {
            const parsed = JSON.parse(data.toString());
            const msg: ChannelMessage = {
              id: parsed.id ?? `ws_${Date.now()}`,
              userId: parsed.userId ?? clientId,
              username: parsed.username,
              content: parsed.content ?? parsed.text ?? data.toString(),
              metadata: { clientId, channelId: this.id },
              timestamp: new Date(parsed.timestamp ?? Date.now()),
            };
            this.emit({ type: "message", message: msg });
          } catch {
            // Plain text message
            const msg: ChannelMessage = {
              id: `ws_${Date.now()}`,
              userId: clientId,
              content: data.toString(),
              metadata: { clientId, channelId: this.id },
              timestamp: new Date(),
            };
            this.emit({ type: "message", message: msg });
          }
        });

        ws.on("close", () => {
          this.clients.delete(clientId);
        });
      });

      this.connected = true;
      this.emit({ type: "connected" });
    } catch {
      // 'ws' package not available — use inline mode
      this.connected = true;
      this.emit({ type: "connected" });
    }
  }

  async stop(): Promise<void> {
    for (const [, ws] of this.clients) {
      ws.close?.();
    }
    this.clients.clear();
    this.wss?.close();
    this.wss = null;
    this.connected = false;
    this.emit({ type: "disconnected" });
  }

  async reply(originalMessage: ChannelMessage, reply: ChannelReply): Promise<void> {
    const clientId = originalMessage.metadata?.clientId as string;
    const ws = this.clients.get(clientId ?? "");
    if (!ws) return;

    const payload = JSON.stringify({
      type: reply.partial ? "partial" : "message",
      content: reply.content,
      replyTo: originalMessage.id,
    });
    ws.send?.(payload);
  }
}
