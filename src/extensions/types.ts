/** Extension system types — 第三方扩展注入 tools / adapters / channels. */

import type { ToolHandler } from "../agent/tool-registry.js";
import type { ModelAdapter } from "../agent/adapters/base.js";
import type { ChannelAdapter } from "../channels/base.js";

export interface ExtensionManifest {
  name: string;
  version: string;
  description?: string;
  entry: string;
  provides?: string[];
  dependencies?: string[];
}

export interface ExtensionContext {
  registerTool(handler: ToolHandler): void;
  registerAdapter(adapter: ModelAdapter): void;
  registerChannel(channel: ChannelAdapter): void;
  log: {
    info: (msg: string, data?: unknown) => void;
    warn: (msg: string, data?: unknown) => void;
    error: (msg: string, data?: unknown) => void;
  };
}

export interface Extension {
  readonly manifest: ExtensionManifest;
  activate(ctx: ExtensionContext): Promise<void>;
  deactivate?(): Promise<void>;
}
