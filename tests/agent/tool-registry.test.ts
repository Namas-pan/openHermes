import { describe, it, expect } from "vitest";
import { ToolRegistry } from "../../src/agent/tool-registry.js";
import type { ToolHandler } from "../../src/agent/tool-registry.js";

const makeTool = (
  name: string,
  execute: ToolHandler["execute"] = async () => "ok",
): ToolHandler => ({
  definition: { name, description: `${name} desc`, parameters: { type: "object" } },
  execute,
});

describe("ToolRegistry", () => {
  it("registers and reports size", () => {
    const r = new ToolRegistry();
    r.register(makeTool("a"));
    expect(r.size).toBe(1);
  });

  it("get returns handler, undefined for unknown", () => {
    const r = new ToolRegistry();
    const t = makeTool("a");
    r.register(t);
    expect(r.get("a")).toBe(t);
    expect(r.get("missing")).toBeUndefined();
  });

  it("listNames preserves registration order", () => {
    const r = new ToolRegistry();
    r.register(makeTool("first"));
    r.register(makeTool("second"));
    r.register(makeTool("third"));
    expect(r.listNames()).toEqual(["first", "second", "third"]);
  });

  it("getDefinitions returns only definitions", () => {
    const r = new ToolRegistry();
    r.register(makeTool("a"));
    const defs = r.getDefinitions();
    expect(defs).toHaveLength(1);
    expect(defs[0]).toEqual({
      name: "a",
      description: "a desc",
      parameters: { type: "object" },
    });
    expect((defs[0] as Record<string, unknown>).execute).toBeUndefined();
  });

  it("re-registering same name overwrites", async () => {
    const r = new ToolRegistry();
    r.register(makeTool("a", async () => "v1"));
    r.register(makeTool("a", async () => "v2"));
    expect(r.size).toBe(1);
    expect(await r.execute("a", {})).toBe("v2");
  });

  it("unregister returns true/false", () => {
    const r = new ToolRegistry();
    r.register(makeTool("a"));
    expect(r.unregister("a")).toBe(true);
    expect(r.unregister("a")).toBe(false);
  });

  it("execute unknown tool returns error JSON", async () => {
    const r = new ToolRegistry();
    const out = await r.execute("missing", {});
    expect(JSON.parse(out)).toEqual({ error: "Unknown tool: missing" });
  });

  it("execute returns handler result verbatim", async () => {
    const r = new ToolRegistry();
    r.register(makeTool("a", async (args) => JSON.stringify({ got: args })));
    expect(await r.execute("a", { x: 1 })).toBe('{"got":{"x":1}}');
  });

  it("execute wraps thrown Error", async () => {
    const r = new ToolRegistry();
    r.register(
      makeTool("a", async () => {
        throw new Error("boom");
      }),
    );
    const out = JSON.parse(await r.execute("a", {}));
    expect(out).toEqual({ error: "boom" });
  });

  it("execute wraps non-Error throw", async () => {
    const r = new ToolRegistry();
    r.register(
      makeTool("a", async () => {
        // eslint-disable-next-line @typescript-eslint/no-throw-literal
        throw "string-error";
      }),
    );
    const out = JSON.parse(await r.execute("a", {}));
    expect(out).toEqual({ error: "string-error" });
  });

  it("clone preserves effective tools and execution guards", async () => {
    const r = new ToolRegistry();
    r.register(makeTool("a"));
    r.addGuard((toolName) => (toolName === "a" ? "blocked" : null));

    const cloned = r.clone();

    expect(cloned.get("a")).toBeDefined();
    const out = JSON.parse(await cloned.execute("a", {}));
    expect(out).toEqual({ error: "Permission denied: blocked" });
  });

  it("notifies listeners for successful executions and denials", async () => {
    const r = new ToolRegistry();
    const events: Array<{ name: string; success: boolean; denied?: string }> = [];
    r.register(makeTool("ok"));
    r.register(makeTool("blocked"));
    r.addGuard((toolName) => (toolName === "blocked" ? "nope" : null));
    r.addListener(async (event) => {
      events.push({ name: event.name, success: event.success, denied: event.denied });
    });

    await r.execute("ok", { x: 1 });
    await r.execute("blocked", {});

    expect(events).toEqual([
      { name: "ok", success: true, denied: undefined },
      { name: "blocked", success: false, denied: "nope" },
    ]);
  });
});
