/** Tool registry — self-registering tool definitions. */

import type { ToolDefinition } from "./adapters/base.js";

export interface ToolHandler {
  /** Tool definition for the LLM */
  definition: ToolDefinition;
  /** Execute the tool with given arguments */
  execute(args: Record<string, unknown>): Promise<string>;
}

/** Execution guard — called before each tool execution. Returns denial message or null to allow. */
export type ToolGuard = (toolName: string, args: Record<string, unknown>) => string | null;

export interface ToolExecutionEvent {
  name: string;
  args: Record<string, unknown>;
  result: string;
  success: boolean;
  denied?: string;
  error?: string;
  timestamp: Date;
}

export type ToolListener = (event: ToolExecutionEvent) => void | Promise<void>;

export class ToolRegistry {
  private tools: Map<string, ToolHandler> = new Map();
  private guards: ToolGuard[] = [];
  private listeners: ToolListener[] = [];

  /** Register a tool handler. */
  register(handler: ToolHandler): void {
    this.tools.set(handler.definition.name, handler);
  }

  /** Unregister a tool by name. */
  unregister(name: string): boolean {
    return this.tools.delete(name);
  }

  /** Add an execution guard. Guards are checked in order; first non-null return blocks execution. */
  addGuard(guard: ToolGuard): void {
    this.guards.push(guard);
  }

  /** Add an execution listener. Listeners are notified after execution or denial. */
  addListener(listener: ToolListener): void {
    this.listeners.push(listener);
  }

  /** Copy this registry's execution guards into another registry. */
  copyGuardsTo(target: ToolRegistry): void {
    for (const guard of this.guards) {
      target.addGuard(guard);
    }
  }

  /** Copy this registry's execution listeners into another registry. */
  copyListenersTo(target: ToolRegistry): void {
    for (const listener of this.listeners) {
      target.addListener(listener);
    }
  }

  /** Copy the effective tools and guards into another registry. */
  copyInto(target: ToolRegistry): void {
    for (const name of this.listNames()) {
      const handler = this.get(name);
      if (handler) target.register(handler);
    }
    this.copyGuardsTo(target);
    this.copyListenersTo(target);
  }

  /** Clone the effective tool set and guards into a fresh ToolRegistry. */
  clone(): ToolRegistry {
    const cloned = new ToolRegistry();
    this.copyInto(cloned);
    return cloned;
  }

  /** Get a tool handler by name. */
  get(name: string): ToolHandler | undefined {
    return this.tools.get(name);
  }

  /** Get all registered tool definitions. */
  getDefinitions(): ToolDefinition[] {
    return Array.from(this.tools.values()).map((h) => h.definition);
  }

  /** Execute a tool by name. */
  async execute(name: string, args: Record<string, unknown>): Promise<string> {
    const handler = this.tools.get(name);
    if (!handler) {
      const result = JSON.stringify({ error: `Unknown tool: ${name}` });
      await this.emit({
        name,
        args,
        result,
        success: false,
        error: `Unknown tool: ${name}`,
        timestamp: new Date(),
      });
      return result;
    }

    // Check execution guards
    for (const guard of this.guards) {
      const denial = guard(name, args);
      if (denial) {
        const result = JSON.stringify({ error: `Permission denied: ${denial}` });
        await this.emit({
          name,
          args,
          result,
          success: false,
          denied: denial,
          error: denial,
          timestamp: new Date(),
        });
        return result;
      }
    }

    try {
      const result = await handler.execute(args);
      await this.emit({
        name,
        args,
        result,
        success: true,
        timestamp: new Date(),
      });
      return result;
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      const result = JSON.stringify({
        error: err instanceof Error ? err.message : String(err),
      });
      await this.emit({
        name,
        args,
        result,
        success: false,
        error,
        timestamp: new Date(),
      });
      return result;
    }
  }

  private async emit(event: ToolExecutionEvent): Promise<void> {
    for (const listener of this.listeners) {
      try {
        await listener(event);
      } catch {
        // Listener failures should never break tool execution.
      }
    }
  }

  /** Number of registered tools. */
  get size(): number {
    return this.tools.size;
  }

  /** List all tool names. */
  listNames(): string[] {
    return Array.from(this.tools.keys());
  }
}
