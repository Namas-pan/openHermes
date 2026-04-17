/** IRC adapter — via raw IRC protocol using TCP sockets.
 *
 * Basic IRC client for connecting to IRC servers and channels.
 */

import { createConnection, type Socket } from "node:net";
import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface IrcConfig {
  server: string;
  port?: number;
  nick: string;
  channels: string[];
  password?: string;
  useTls?: boolean;
}

export class IrcAdapter extends BaseChannelAdapter {
  readonly platform = "irc";
  private config: IrcConfig;
  private socket: Socket | null = null;
  private messageBuffer = "";

  constructor(config: IrcConfig, channelId?: string) {
    super();
    this.config = config;
    this._id = channelId ?? `irc-${config.nick}@${config.server}`;
  }

  private _id: string;
  get id(): string { return this._id; }

  async start(handler: ChannelEventHandler): Promise<void> {
    this.handler = handler;

    const port = this.config.port ?? (this.config.useTls ? 6697 : 6667);
    this.socket = createConnection({ host: this.config.server, port }, () => {
      if (this.config.password) {
        this.sendRaw(`PASS ${this.config.password}`);
      }
      this.sendRaw(`NICK ${this.config.nick}`);
      this.sendRaw(`USER ${this.config.nick} 0 * :OpenHermes Bot`);

      for (const ch of this.config.channels) {
        this.sendRaw(`JOIN ${ch}`);
      }

      this.connected = true;
      this.emit({ type: "connected" });
    });

    this.socket.on("data", (data) => this.handleData(data.toString()));
    this.socket.on("error", (err) => this.emit({ type: "error", error: err }));
    this.socket.on("close", () => {
      this.connected = false;
      this.emit({ type: "disconnected" });
    });
  }

  async stop(): Promise<void> {
    if (this.socket) {
      this.sendRaw("QUIT :OpenHermes shutting down");
      this.socket.destroy();
      this.socket = null;
    }
    this.connected = false;
    this.emit({ type: "disconnected" });
  }

  async reply(originalMessage: ChannelMessage, reply: ChannelReply): Promise<void> {
    const target = (originalMessage.metadata?.target as string) ?? originalMessage.userId;
    // Split long messages to avoid IRC line length limits
    const lines = reply.content.split("\n");
    for (const line of lines) {
      if (line.trim()) {
        this.sendRaw(`PRIVMSG ${target} :${line}`);
      }
    }
  }

  private handleData(data: string): void {
    this.messageBuffer += data;
    const lines = this.messageBuffer.split("\r\n");
    this.messageBuffer = lines.pop() ?? "";

    for (const line of lines) {
      if (!line) continue;

      // Respond to PING
      if (line.startsWith("PING")) {
        this.sendRaw(line.replace("PING", "PONG"));
        continue;
      }

      this.parseMessage(line);
    }
  }

  private parseMessage(line: string): void {
    const match = line.match(/^:(\S+)!\S+@\S+\s+PRIVMSG\s+(\S+)\s+:(.*)$/);
    if (!match) return;

    const [, sender, target, text] = match;
    if (!sender || !text) return;

    const isChannel = target.startsWith("#");
    const msg: ChannelMessage = {
      id: `irc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      userId: sender,
      content: text,
      metadata: {
        target: isChannel ? target : sender,
        channel: isChannel ? target : null,
        isPrivate: !isChannel,
        channelId: this.id,
      },
      timestamp: new Date(),
    };
    this.emit({ type: "message", message: msg });
  }

  private sendRaw(data: string): void {
    this.socket?.write(`${data}\r\n`);
  }
}
