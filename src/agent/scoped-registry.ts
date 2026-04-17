/** ScopedToolRegistry — wraps a ToolRegistry with a name whitelist.
 *
 * Used by skills to narrow the tool surface for a single agent run
 * without mutating the global registry.
 */

import { ToolRegistry, type ToolHandler } from "./tool-registry.js";
import type { ToolDefinition } from "./adapters/base.js";

export class ScopedToolRegistry extends ToolRegistry {
  private parent: ToolRegistry;
  private allowed: Set<string>;

  constructor(parent: ToolRegistry, allowed: string[]) {
    super();
    this.parent = parent;
    this.allowed = new Set(allowed);
  }

  override get(name: string): ToolHandler | undefined {
    if (!this.allowed.has(name)) return undefined;
    return this.parent.get(name);
  }

  override copyGuardsTo(target: ToolRegistry): void {
    this.parent.copyGuardsTo(target);
  }

  override copyListenersTo(target: ToolRegistry): void {
    this.parent.copyListenersTo(target);
  }

  override getDefinitions(): ToolDefinition[] {
    return this.parent
      .getDefinitions()
      .filter((d) => this.allowed.has(d.name));
  }

  override async execute(
    name: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    if (!this.allowed.has(name)) {
      return JSON.stringify({ error: `Unknown tool: ${name}` });
    }
    return this.parent.execute(name, args);
  }

  override get size(): number {
    return this.getDefinitions().length;
  }

  override listNames(): string[] {
    return this.parent.listNames().filter((n) => this.allowed.has(n));
  }
}
