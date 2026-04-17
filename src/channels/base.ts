/** Channel adapter interface — base for all platform integrations.
 *
 * Inspired by OpenClaw's ChannelAdapter pattern, simplified.
 */

/** A message received from a channel. */
export interface ChannelMessage {
  /** Unique message ID within the channel */
  id: string;
  /** Channel-specific user ID */
  userId: string;
  /** Display name of the sender */
  username?: string;
  /** Message text content */
  content: string;
  /** Platform-specific metadata */
  metadata?: Record<string, unknown>;
  /** Timestamp */
  timestamp: Date;
}

/** A reply to send back to the channel. */
export interface ChannelReply {
  /** Text content of the reply */
  content: string;
  /** Whether this is a partial/streaming reply */
  partial?: boolean;
  /** Platform-specific metadata */
  metadata?: Record<string, unknown>;
}

export type ChannelHealthState = "healthy" | "degraded" | "stopped";

export interface ChannelErrorInfo {
  message: string;
  at: number;
  phase: "start" | "stop" | "event" | "reply";
}

export interface ChannelReliabilityStatus {
  health: ChannelHealthState;
  lastReplyAt?: number;
  lastFailureAt?: number;
  failureCount: number;
  consecutiveFailures: number;
  successCount: number;
  retryCount: number;
  backoffUntil?: number;
  recentErrors: ChannelErrorInfo[];
}

/** Channel adapter configuration. */
export interface ChannelConfig {
  /** Unique channel identifier */
  channelId: string;
  /** Whether the channel is enabled */
  enabled: boolean;
  /** Platform-specific configuration */
  options?: Record<string, unknown>;
}

/** Event types for channel lifecycle. */
export type ChannelEvent =
  | { type: "message"; message: ChannelMessage }
  | { type: "error"; error: Error }
  | { type: "connected" }
  | { type: "disconnected" };

export type ChannelEventHandler = (event: ChannelEvent) => void;

/** Base channel adapter interface.
 *
 * Each platform (Telegram, Discord, etc.) implements this interface.
 * The gateway registers channels and routes messages to/from them.
 */
export interface ChannelAdapter {
  /** Channel identifier (e.g., "telegram-main") */
  readonly id: string;

  /** Platform name (e.g., "telegram", "discord") */
  readonly platform: string;

  /** Start listening for messages. */
  start(handler: ChannelEventHandler): Promise<void>;

  /** Stop listening and disconnect. */
  stop(): Promise<void>;

  /** Send a reply to a specific user/chat. */
  reply(originalMessage: ChannelMessage, reply: ChannelReply): Promise<void>;

  /** Check if the channel is currently connected. */
  isConnected(): boolean;
}

/** Abstract base class with common channel logic. */
export abstract class BaseChannelAdapter implements ChannelAdapter {
  abstract readonly id: string;
  abstract readonly platform: string;

  protected connected = false;
  protected handler: ChannelEventHandler | null = null;

  abstract start(handler: ChannelEventHandler): Promise<void>;
  abstract stop(): Promise<void>;
  abstract reply(originalMessage: ChannelMessage, reply: ChannelReply): Promise<void>;

  isConnected(): boolean {
    return this.connected;
  }

  protected emit(event: ChannelEvent): void {
    if (this.connected && this.handler) {
      this.handler(event);
    }
  }
}
