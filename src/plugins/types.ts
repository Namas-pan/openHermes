/** Plugin system types. */

import type { ToolHandler } from "../agent/tool-registry.js";
import type { ModelAdapter } from "../agent/adapters/base.js";
import type { ChannelAdapter } from "../channels/base.js";

/** Plugin lifecycle states. */
export type PluginState = "unloaded" | "loaded" | "started" | "stopped" | "error";
export type PluginPermission =
  | "service.register"
  | "tool.register"
  | "adapter.register"
  | "channel.register";

/** Plugin descriptor — static metadata about a plugin. */
export interface PluginDescriptor {
  /** Unique plugin name */
  name: string;
  /** Semantic version */
  version: string;
  /** Human-readable description */
  description?: string;
  /** Plugin dependencies (names of other plugins) */
  dependencies?: string[];
  /** Relative module entry used by directory-based plugin discovery */
  entry?: string;
  /** Declared contribution hints exposed by the plugin */
  provides?: string[];
  /** Explicit permissions required for runtime contribution registration */
  permissions?: PluginPermission[];
}

/** Plugin context — runtime services available to plugins. */
export interface PluginContext {
  /** Get a registered service by name */
  getService<T = unknown>(name: string): T | undefined;
  /** Register a service */
  registerService(name: string, service: unknown): void;
  /** Register a tool contribution */
  registerTool(handler: ToolHandler): void;
  /** Register a model adapter contribution */
  registerAdapter(adapter: ModelAdapter): void;
  /** Register a channel contribution */
  registerChannel(channel: ChannelAdapter): void;
  /** Logger scoped to this plugin */
  log: {
    info: (msg: string, data?: unknown) => void;
    warn: (msg: string, data?: unknown) => void;
    error: (msg: string, data?: unknown) => void;
  };
}

/** Plugin interface — every plugin must implement this. */
export interface Plugin {
  /** Plugin metadata */
  readonly descriptor: PluginDescriptor;

  /** Initialize the plugin. Called once after load. */
  init(ctx: PluginContext): Promise<void>;

  /** Start the plugin. Called when the system starts. */
  start(): Promise<void>;

  /** Stop the plugin. Called during graceful shutdown. */
  stop(): Promise<void>;
}
