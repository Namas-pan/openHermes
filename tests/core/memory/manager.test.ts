import { describe, it, expect, beforeEach } from "vitest";
import { MemoryManager } from "../../../src/core/memory/manager.js";
import { BuiltinMemoryProvider } from "../../../src/core/memory/builtin.js";
import type { MemoryProvider, MemoryEntry, MemorySearchResult } from "../../../src/core/memory/types.js";

describe("BuiltinMemoryProvider", () => {
  let provider: BuiltinMemoryProvider;

  beforeEach(() => {
    provider = new BuiltinMemoryProvider();
  });

  it("writes and reads entries", async () => {
    const entry = await provider.write({ key: "test", value: "hello world" });
    expect(entry.id).toBeTruthy();
    expect(entry.key).toBe("test");
    expect(entry.value).toBe("hello world");

    const read = await provider.read(entry.id);
    expect(read).not.toBeNull();
    expect(read!.value).toBe("hello world");
  });

  it("returns null for nonexistent entry", async () => {
    expect(await provider.read("nonexistent")).toBeNull();
  });

  it("searches by key and value", async () => {
    await provider.write({ key: "python_version", value: "3.11.4" });
    await provider.write({ key: "node_version", value: "22.1.0" });
    await provider.write({ key: "database", value: "PostgreSQL 14" });

    const results = await provider.search("python");
    expect(results.length).toBe(1);
    expect(results[0]!.entry.key).toBe("python_version");
  });

  it("lists entries with tag filter", async () => {
    await provider.write({ key: "a", value: "1", tags: ["env"] });
    await provider.write({ key: "b", value: "2", tags: ["config"] });
    await provider.write({ key: "c", value: "3", tags: ["env", "config"] });

    const envEntries = await provider.list({ tags: ["env"] });
    expect(envEntries.length).toBe(2);
  });

  it("deletes entries", async () => {
    const entry = await provider.write({ key: "temp", value: "delete me" });
    expect(await provider.delete(entry.id)).toBe(true);
    expect(await provider.read(entry.id)).toBeNull();
  });

  it("builds prompt section", async () => {
    await provider.write({ key: "fact", value: "The sky is blue" });
    const section = await provider.buildPromptSection("sky");
    expect(section).toContain("memory-context");
    expect(section).toContain("The sky is blue");
  });
});

// Mock external provider for MemoryManager tests
class MockExternalProvider implements MemoryProvider {
  readonly name = "mock";
  private entries: Map<string, MemoryEntry> = new Map();
  private counter = 0;
  shouldFail = false;

  async write(entry: Omit<MemoryEntry, "id" | "createdAt" | "updatedAt">): Promise<MemoryEntry> {
    if (this.shouldFail) throw new Error("Provider unavailable");
    const full: MemoryEntry = {
      ...entry,
      id: `ext_${++this.counter}`,
      createdAt: Date.now() / 1000,
      updatedAt: Date.now() / 1000,
    };
    this.entries.set(full.id, full);
    return full;
  }

  async read(id: string): Promise<MemoryEntry | null> {
    return this.entries.get(id) ?? null;
  }

  async search(query: string, limit?: number): Promise<MemorySearchResult[]> {
    const results: MemorySearchResult[] = [];
    for (const entry of this.entries.values()) {
      if (entry.value.toLowerCase().includes(query.toLowerCase())) {
        results.push({ entry, relevance: 0.7 });
      }
    }
    return results.slice(0, limit ?? 10);
  }

  async list(): Promise<MemoryEntry[]> {
    return Array.from(this.entries.values());
  }

  async delete(): Promise<boolean> {
    return true;
  }

  async buildPromptSection(): Promise<string> {
    return "<memory-context>External memories</memory-context>";
  }
}

describe("MemoryManager", () => {
  let manager: MemoryManager;

  beforeEach(() => {
    manager = new MemoryManager();
  });

  it("writes to builtin provider", async () => {
    const entry = await manager.write({ key: "test", value: "hello" });
    expect(entry.key).toBe("test");

    const read = await manager.read(entry.id);
    expect(read).not.toBeNull();
  });

  it("allows one external provider", async () => {
    const ext1 = new MockExternalProvider();
    const ext2 = new MockExternalProvider();

    manager.registerExternal(ext1);
    manager.registerExternal(ext2); // Should warn and skip

    // ext1 should be the active external
    manager.removeExternal();
    manager.registerExternal(ext2); // Now ext2 can be registered
  });

  it("syncs writes to external provider", async () => {
    const ext = new MockExternalProvider();
    manager.registerExternal(ext);

    await manager.write({ key: "synced", value: "synced data for both providers" });

    const extResults = await ext.search("synced");
    expect(extResults.length).toBe(1);
  });

  it("gracefully handles external provider failure", async () => {
    const ext = new MockExternalProvider();
    ext.shouldFail = true;
    manager.registerExternal(ext);

    // Should not throw — fault isolated
    const entry = await manager.write({ key: "safe", value: "still works" });
    expect(entry.key).toBe("safe");
  });

  it("searches across all providers", async () => {
    await manager.write({ key: "builtin_fact", value: "TypeScript is typed" });

    const ext = new MockExternalProvider();
    await ext.write({ key: "ext_fact", value: "TypeScript compiles to JS" });
    manager.registerExternal(ext);

    const results = await manager.search("TypeScript");
    expect(results.length).toBe(2);
  });

  it("builds combined prompt section", async () => {
    await manager.write({ key: "fact", value: "Hello" });
    const ext = new MockExternalProvider();
    manager.registerExternal(ext);

    const section = await manager.buildPromptSection();
    expect(section).toContain("memory-context");
  });

  it("shuts down cleanly", async () => {
    const ext = new MockExternalProvider();
    manager.registerExternal(ext);
    await manager.shutdown();
    // Should not throw
  });
});
