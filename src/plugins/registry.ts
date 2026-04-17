/** Plugin registry — unified registration center with generic factory pattern.
 *
 * Inspired by OpenClaw's registerXxx pattern but consolidated into
 * a single generic registry to eliminate duplicate code.
 */

import type {
  Plugin,
  PluginContext,
  PluginPermission,
  PluginState,
} from "./types.js";
import type { ToolRegistry, ToolHandler } from "../agent/tool-registry.js";
import type { ModelAdapter } from "../agent/adapters/base.js";
import type { ChannelAdapter } from "../channels/base.js";
import {
  describePluginContribution,
  type ContributionRecord,
  type ContributionSource,
} from "../capabilities/contributions.js";

export interface RegistryEntry {
  plugin: Plugin;
  state: PluginState;
  error?: Error;
  source?: ContributionSource;
}

export interface PluginRegistryDeps {
  toolRegistry?: ToolRegistry;
  adapters?: Map<string, ModelAdapter>;
  channels?: Map<string, ChannelAdapter>;
}

export class PluginRegistry {
  private plugins: Map<string, RegistryEntry> = new Map();
  private services: Map<string, unknown> = new Map();
  private deps: PluginRegistryDeps;

  constructor(deps: PluginRegistryDeps = {}) {
    this.deps = deps;
  }

  /** Register a plugin. Throws if a plugin with the same name exists. */
  register(plugin: Plugin, source?: ContributionSource): void {
    const name = plugin.descriptor.name;
    if (this.plugins.has(name)) {
      throw new Error(`Plugin "${name}" is already registered.`);
    }
    this.plugins.set(name, { plugin, state: "unloaded", source });
  }

  /** Unregister a plugin by name. Only possible if not started. */
  unregister(name: string): boolean {
    const entry = this.plugins.get(name);
    if (!entry) return false;
    if (entry.state === "started") {
      throw new Error(`Cannot unregister plugin "${name}" while it is started.`);
    }
    return this.plugins.delete(name);
  }

  /** Get a plugin by name. */
  get(name: string): Plugin | undefined {
    return this.plugins.get(name)?.plugin;
  }

  /** Get plugin state. */
  getState(name: string): PluginState | undefined {
    return this.plugins.get(name)?.state;
  }

  /** Initialize a plugin (resolves dependencies first). */
  async init(name: string): Promise<void> {
    const entry = this.plugins.get(name);
    if (!entry) throw new Error(`Plugin "${name}" not found.`);
    if (entry.state !== "unloaded") return;

    // Resolve dependencies
    const deps = entry.plugin.descriptor.dependencies ?? [];
    for (const dep of deps) {
      const depState = this.getState(dep);
      if (!depState) {
        throw new Error(`Plugin "${name}" depends on "${dep}" which is not registered.`);
      }
      if (depState === "unloaded") {
        await this.init(dep);
      }
    }

    const ctx = this.createContext(name);
    try {
      await entry.plugin.init(ctx);
      entry.state = "loaded";
    } catch (err) {
      entry.state = "error";
      entry.error = err instanceof Error ? err : new Error(String(err));
      throw err;
    }
  }

  /** Start a plugin. Must be initialized first. */
  async start(name: string): Promise<void> {
    const entry = this.plugins.get(name);
    if (!entry) throw new Error(`Plugin "${name}" not found.`);
    if (entry.state === "started") return;
    if (entry.state === "unloaded") {
      await this.init(name);
    }

    // Start dependencies first
    const deps = entry.plugin.descriptor.dependencies ?? [];
    for (const dep of deps) {
      if (this.getState(dep) !== "started") {
        await this.start(dep);
      }
    }

    try {
      await entry.plugin.start();
      entry.state = "started";
    } catch (err) {
      entry.state = "error";
      entry.error = err instanceof Error ? err : new Error(String(err));
      throw err;
    }
  }

  /** Stop a plugin. */
  async stop(name: string): Promise<void> {
    const entry = this.plugins.get(name);
    if (!entry) throw new Error(`Plugin "${name}" not found.`);
    if (entry.state !== "started") return;

    try {
      await entry.plugin.stop();
      entry.state = "stopped";
    } catch (err) {
      entry.state = "error";
      entry.error = err instanceof Error ? err : new Error(String(err));
      throw err;
    }
  }

  /** Initialize all registered plugins (respects dependency order). */
  async initAll(): Promise<void> {
    for (const name of this.plugins.keys()) {
      if (this.getState(name) === "unloaded") {
        await this.init(name);
      }
    }
  }

  /** Start all initialized plugins. */
  async startAll(): Promise<void> {
    for (const name of this.plugins.keys()) {
      if (this.getState(name) !== "started") {
        await this.start(name);
      }
    }
  }

  /** Stop all started plugins. */
  async stopAll(): Promise<void> {
    for (const name of this.plugins.keys()) {
      if (this.getState(name) === "started") {
        await this.stop(name);
      }
    }
  }

  /** Register a service. */
  registerService(name: string, service: unknown): void {
    this.services.set(name, service);
  }

  /** Get a registered service. */
  getService<T = unknown>(name: string): T | undefined {
    return this.services.get(name) as T | undefined;
  }

  /** Get declared plugin permissions. */
  getPermissions(name: string): PluginPermission[] {
    return this.plugins.get(name)?.plugin.descriptor.permissions ?? [];
  }

  /** List all registered plugin names. */
  listPlugins(): Array<{
    name: string;
    version: string;
    state: PluginState;
    description?: string;
    provides?: string[];
    permissions?: PluginPermission[];
  }> {
    return Array.from(this.plugins.entries()).map(([name, entry]) => ({
      name,
      version: entry.plugin.descriptor.version,
      state: entry.state,
      description: entry.plugin.descriptor.description,
      provides: entry.plugin.descriptor.provides,
      permissions: entry.plugin.descriptor.permissions,
    }));
  }

  /** List plugins as unified capability contributions. */
  listContributions(): ContributionRecord[] {
    return Array.from(this.plugins.values()).map((entry) =>
      describePluginContribution({
        descriptor: entry.plugin.descriptor,
        state: entry.state,
        source: entry.source,
      }),
    );
  }

  /** Number of registered plugins. */
  get size(): number {
    return this.plugins.size;
  }

  private createContext(_pluginName: string): PluginContext {
    const self = this;
    const requirePermission = (permission: PluginPermission): void => {
      const granted = self.getPermissions(_pluginName);
      if (!granted.includes(permission)) {
        throw new Error(
          `Plugin "${_pluginName}" missing required permission "${permission}"`,
        );
      }
    };
    return {
      getService<T>(name: string): T | undefined {
        return self.getService<T>(name);
      },
      registerService(name: string, service: unknown): void {
        requirePermission("service.register");
        self.registerService(name, service);
      },
      registerTool(handler: ToolHandler): void {
        requirePermission("tool.register");
        if (!self.deps.toolRegistry) {
          throw new Error("toolRegistry not provided");
        }
        self.deps.toolRegistry.register(handler);
      },
      registerAdapter(adapter: ModelAdapter): void {
        requirePermission("adapter.register");
        if (!self.deps.adapters) {
          throw new Error("adapters map not provided");
        }
        self.deps.adapters.set(adapter.provider, adapter);
      },
      registerChannel(channel: ChannelAdapter): void {
        requirePermission("channel.register");
        if (!self.deps.channels) {
          throw new Error("channels map not provided");
        }
        self.deps.channels.set(channel.id, channel);
      },
      log: {
        info: (msg: string, data?: unknown) => console.info(`[plugin:${_pluginName}] ${msg}`, data ?? ""),
        warn: (msg: string, data?: unknown) => console.warn(`[plugin:${_pluginName}] ${msg}`, data ?? ""),
        error: (msg: string, data?: unknown) => console.error(`[plugin:${_pluginName}] ${msg}`, data ?? ""),
      },
    };
  }
}
