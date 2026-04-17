/** Built-in memory provider — SQLite-backed memory storage.
 *
 * Simple key-value memory with tag-based categorization.
 * Uses the SessionStore's SQLite infrastructure.
 */

import type { MemoryProvider, MemoryEntry, MemorySearchResult } from "./types.js";

// In-memory implementation for now; can be backed by SQLite later
export class BuiltinMemoryProvider implements MemoryProvider {
  readonly name = "builtin";
  private entries: Map<string, MemoryEntry> = new Map();
  private idCounter = 0;

  async initialize(): Promise<void> {
    // No-op for in-memory provider
  }

  async write(entry: Omit<MemoryEntry, "id" | "createdAt" | "updatedAt">): Promise<MemoryEntry> {
    const id = `mem_${++this.idCounter}`;
    const now = Date.now() / 1000;
    const full: MemoryEntry = {
      ...entry,
      id,
      createdAt: now,
      updatedAt: now,
    };
    this.entries.set(id, full);
    return full;
  }

  async read(id: string): Promise<MemoryEntry | null> {
    return this.entries.get(id) ?? null;
  }

  async search(query: string, limit = 10): Promise<MemorySearchResult[]> {
    const lower = query.toLowerCase();
    const results: MemorySearchResult[] = [];

    for (const entry of this.entries.values()) {
      const keyMatch = entry.key.toLowerCase().includes(lower);
      const valueMatch = entry.value.toLowerCase().includes(lower);
      if (keyMatch || valueMatch) {
        results.push({
          entry,
          relevance: keyMatch && valueMatch ? 1.0 : keyMatch ? 0.8 : 0.5,
        });
      }
    }

    return results
      .sort((a, b) => b.relevance - a.relevance)
      .slice(0, limit);
  }

  async list(options?: { tags?: string[]; limit?: number; offset?: number }): Promise<MemoryEntry[]> {
    let entries = Array.from(this.entries.values());

    if (options?.tags && options.tags.length > 0) {
      entries = entries.filter((e) =>
        e.tags?.some((t) => options.tags!.includes(t)),
      );
    }

    const offset = options?.offset ?? 0;
    const limit = options?.limit ?? 100;
    return entries.slice(offset, offset + limit);
  }

  async delete(id: string): Promise<boolean> {
    return this.entries.delete(id);
  }

  async buildPromptSection(query?: string): Promise<string> {
    let entries: MemoryEntry[];

    if (query) {
      const results = await this.search(query, 5);
      entries = results.map((r) => r.entry);
    } else {
      const all = await this.list({ limit: 10 });
      entries = all;
    }

    if (entries.length === 0) return "";

    const lines = entries.map(
      (e) => `- [${e.key}]: ${e.value.slice(0, 200)}`,
    );
    return `<memory-context>\nRelevant memories:\n${lines.join("\n")}\n</memory-context>`;
  }

  async shutdown(): Promise<void> {
    this.entries.clear();
  }
}
