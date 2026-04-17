/** Memory manager — orchestrates multiple memory providers.
 *
 * Ported from Hermes memory_manager.py.
 * Rules:
 *   - BuiltinMemoryProvider is always registered (cannot be removed)
 *   - At most one external provider allowed (prevents schema bloat)
 *   - All operations are fault-isolated: one provider failing won't block others
 */

import { BuiltinMemoryProvider } from "./builtin.js";
import type { MemoryProvider, MemoryEntry, MemorySearchResult } from "./types.js";

export class MemoryManager {
  private builtin: BuiltinMemoryProvider;
  private external: MemoryProvider | null = null;
  private initialized = false;

  constructor() {
    this.builtin = new BuiltinMemoryProvider();
  }

  /** Initialize all providers. */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    await this.builtin.initialize?.();
    if (this.external) {
      try {
        await this.external.initialize?.();
      } catch (err) {
        console.warn(`Memory provider "${this.external.name}" failed to initialize:`, err);
      }
    }
    this.initialized = true;
  }

  /** Register an external provider (only one allowed). */
  registerExternal(provider: MemoryProvider): void {
    if (this.external) {
      console.warn(
        `Cannot register "${provider.name}": external provider "${this.external.name}" already registered. ` +
        `Only one external memory provider is allowed.`,
      );
      return;
    }
    this.external = provider;
  }

  /** Remove the external provider. */
  removeExternal(): void {
    this.external = null;
  }

  // ── Write ──

  /** Write to all providers. */
  async write(
    entry: Omit<MemoryEntry, "id" | "createdAt" | "updatedAt">,
  ): Promise<MemoryEntry> {
    const result = await this.builtin.write(entry);

    if (this.external) {
      try {
        await this.external.write(entry);
      } catch (err) {
        console.warn(`Memory write failed for "${this.external.name}":`, err);
      }
    }

    return result;
  }

  // ── Read ──

  /** Read from builtin provider. */
  async read(id: string): Promise<MemoryEntry | null> {
    return this.builtin.read(id);
  }

  // ── Search ──

  /** Search across all providers and merge results. */
  async search(query: string, limit = 10): Promise<MemorySearchResult[]> {
    const builtinResults = await this.builtin.search(query, limit);

    if (!this.external) return builtinResults;

    try {
      const externalResults = await this.external.search(query, limit);

      // Merge by key, keeping highest relevance
      const merged = new Map<string, MemorySearchResult>();
      for (const r of [...builtinResults, ...externalResults]) {
        const existing = merged.get(r.entry.key);
        if (!existing || r.relevance > existing.relevance) {
          merged.set(r.entry.key, r);
        }
      }

      return Array.from(merged.values())
        .sort((a, b) => b.relevance - a.relevance)
        .slice(0, limit);
    } catch {
      return builtinResults;
    }
  }

  // ── Prompt building ──

  /** Build system prompt section from all providers. */
  async buildPromptSection(query?: string): Promise<string> {
    const builtinSection = await this.builtin.buildPromptSection(query);

    if (!this.external) return builtinSection;

    try {
      const externalSection = await this.external.buildPromptSection(query);
      if (!builtinSection) return externalSection;
      if (!externalSection) return builtinSection;
      return `${builtinSection}\n\n${externalSection}`;
    } catch {
      return builtinSection;
    }
  }

  // ── Lifecycle ──

  /** Shutdown all providers. */
  async shutdown(): Promise<void> {
    // Shutdown in reverse order
    if (this.external) {
      try {
        await this.external.shutdown?.();
      } catch {
        // Best effort
      }
    }
    await this.builtin.shutdown?.();
    this.initialized = false;
  }
}
