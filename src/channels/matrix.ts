/** Matrix adapter — via Matrix Client-Server API.
 *
 * Supports homeserver communication using the Matrix protocol.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface MatrixConfig {
  homeserverUrl: string;
  accessToken: string;
  userId: string;
  pollInterval?: number;
}

export class MatrixAdapter extends BaseChannelAdapter {
  readonly platform = "matrix";
  private config: MatrixConfig;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private sinceToken: string | null = null;

  constructor(config: MatrixConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `matrix-${config.userId}`;
  }

  private _id: string;
  get id(): string { return this._id; }

  async start(handler: ChannelEventHandler): Promise<void> {
    this.handler = handler;
    // Verify connection
    const whoami = await this.apiCall("/_matrix/client/v3/account/whoami");
    if (!whoami.user_id) throw new Error("Invalid Matrix access token");

    this.connected = true;
    this.emit({ type: "connected" });

    const interval = this.config.pollInterval ?? 3000;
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
    const roomId = originalMessage.metadata?.roomId as string;
    if (!roomId) return;

    await this.apiCall(`/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${Date.now()}`, "PUT", {
      msgtype: "m.text",
      body: reply.content,
    });
  }

  private async poll(): Promise<void> {
    try {
      const params = new URLSearchParams({ timeout: "0" });
      if (this.sinceToken) params.set("since", this.sinceToken);

      const data = await this.apiCall(`/_matrix/client/v3/sync?${params}`);

      if (data.next_batch) this.sinceToken = data.next_batch;

      const rooms = data.rooms?.join ?? {};
      for (const [roomId, roomData] of Object.entries(rooms) as any) {
        const events = roomData.timeline?.events ?? [];
        for (const event of events) {
          if (event.type !== "m.room.message" || event.sender === this.config.userId) continue;
          if (event.content?.msgtype !== "m.text") continue;

          const msg: ChannelMessage = {
            id: event.event_id,
            userId: event.sender,
            content: event.content.body,
            metadata: { roomId, channelId: this.id },
            timestamp: new Date(event.origin_server_ts),
          };
          this.emit({ type: "message", message: msg });
        }
      }
    } catch (err) {
      this.emit({ type: "error", error: err as Error });
    }
  }

  private async apiCall(path: string, method: string = "GET", body?: unknown): Promise<any> {
    const url = new URL(path, this.config.homeserverUrl);
    url.searchParams.set("access_token", this.config.accessToken);

    const res = await fetch(url.toString(), {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    return res.json();
  }
}
