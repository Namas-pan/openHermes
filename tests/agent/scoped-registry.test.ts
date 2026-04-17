import { describe, it, expect } from "vitest";
import { ToolRegistry } from "../../src/agent/tool-registry.js";
import { ScopedToolRegistry } from "../../src/agent/scoped-registry.js";
import type { ToolHandler } from "../../src/agent/tool-registry.js";

const tool = (name: string, out = "ok"): ToolHandler => ({
  definition: { name, description: "", parameters: {} },
  execute: async () => out,
});

describe("ScopedToolRegistry", () => {
  const parent = new ToolRegistry();
  parent.register(tool("a", "A"));
  parent.register(tool("b", "B"));
  parent.register(tool("c", "C"));

  it("filters getDefinitions by whitelist", () => {
    const s = new ScopedToolRegistry(parent, ["a", "c"]);
    expect(s.getDefinitions().map((d) => d.name)).toEqual(["a", "c"]);
  });

  it("blocks execute for out-of-scope tool", async () => {
    const s = new ScopedToolRegistry(parent, ["a"]);
    const out = JSON.parse(await s.execute("b", {}));
    expect(out).toEqual({ error: "Unknown tool: b" });
  });

  it("allows execute for whitelisted tool", async () => {
    const s = new ScopedToolRegistry(parent, ["a"]);
    expect(await s.execute("a", {})).toBe("A");
  });

  it("get returns undefined for out-of-scope", () => {
    const s = new ScopedToolRegistry(parent, ["a"]);
    expect(s.get("b")).toBeUndefined();
    expect(s.get("a")?.definition.name).toBe("a");
  });

  it("listNames filters", () => {
    const s = new ScopedToolRegistry(parent, ["b", "missing"]);
    expect(s.listNames()).toEqual(["b"]);
  });

  it("size reflects filtered count", () => {
    const s = new ScopedToolRegistry(parent, ["a", "c"]);
    expect(s.size).toBe(2);
  });

  it("forwards parent listeners when cloned", async () => {
    const localParent = new ToolRegistry();
    localParent.register(tool("a", "A"));
    const events: string[] = [];
    localParent.addListener((event) => {
      events.push(`${event.name}:${event.success}`);
    });

    const scoped = new ScopedToolRegistry(localParent, ["a"]);
    const cloned = scoped.clone();

    expect(await cloned.execute("a", {})).toBe("A");
    expect(events).toEqual(["a:true"]);
  });
});
