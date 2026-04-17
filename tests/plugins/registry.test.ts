import { describe, it, expect, beforeEach } from "vitest";
import { PluginRegistry } from "../../src/plugins/registry.js";
import type { Plugin, PluginContext, PluginDescriptor } from "../../src/plugins/types.js";
import { ToolRegistry } from "../../src/agent/tool-registry.js";

function createTestPlugin(name: string, deps?: string[]): Plugin & { initialized?: boolean; started?: boolean; stopped?: boolean } {
  return {
    descriptor: {
      name,
      version: "1.0.0",
      description: `Test plugin ${name}`,
      dependencies: deps,
    },
    initialized: false,
    started: false,
    stopped: false,

    async init(ctx: PluginContext) {
      this.initialized = true;
    },
    async start() {
      this.started = true;
    },
    async stop() {
      this.stopped = true;
    },
  };
}

describe("PluginRegistry", () => {
  let registry: PluginRegistry;

  beforeEach(() => {
    registry = new PluginRegistry();
  });

  it("registers a plugin", () => {
    const plugin = createTestPlugin("test-plugin");
    registry.register(plugin);
    expect(registry.size).toBe(1);
    expect(registry.get("test-plugin")).toBe(plugin);
  });

  it("rejects duplicate registration", () => {
    registry.register(createTestPlugin("dup"));
    expect(() => registry.register(createTestPlugin("dup"))).toThrow("already registered");
  });

  it("unregisters a plugin", () => {
    registry.register(createTestPlugin("removable"));
    expect(registry.unregister("removable")).toBe(true);
    expect(registry.size).toBe(0);
  });

  it("cannot unregister a started plugin", async () => {
    registry.register(createTestPlugin("active"));
    await registry.start("active");
    expect(() => registry.unregister("active")).toThrow("Cannot unregister");
  });

  it("initializes a plugin", async () => {
    const plugin = createTestPlugin("init-test");
    registry.register(plugin);
    await registry.init("init-test");
    expect(plugin.initialized).toBe(true);
    expect(registry.getState("init-test")).toBe("loaded");
  });

  it("starts a plugin", async () => {
    const plugin = createTestPlugin("start-test");
    registry.register(plugin);
    await registry.start("start-test");
    expect(plugin.initialized).toBe(true);
    expect(plugin.started).toBe(true);
    expect(registry.getState("start-test")).toBe("started");
  });

  it("stops a plugin", async () => {
    const plugin = createTestPlugin("stop-test");
    registry.register(plugin);
    await registry.start("stop-test");
    await registry.stop("stop-test");
    expect(plugin.stopped).toBe(true);
    expect(registry.getState("stop-test")).toBe("stopped");
  });

  it("resolves dependencies in order", async () => {
    const parent = createTestPlugin("parent");
    const child = createTestPlugin("child", ["parent"]);
    registry.register(parent);
    registry.register(child);

    await registry.start("child");

    expect(parent.started).toBe(true);
    expect(child.started).toBe(true);
  });

  it("throws on missing dependency", () => {
    const plugin = createTestPlugin("orphan", ["missing"]);
    registry.register(plugin);
    return expect(registry.init("orphan")).rejects.toThrow("depends on");
  });

  it("handles plugin init errors", async () => {
    const badPlugin: Plugin = {
      descriptor: { name: "bad", version: "1.0.0" },
      async init() { throw new Error("init failed"); },
      async start() {},
      async stop() {},
    };
    registry.register(badPlugin);
    await expect(registry.init("bad")).rejects.toThrow("init failed");
    expect(registry.getState("bad")).toBe("error");
  });

  it("registers and retrieves services", () => {
    registry.registerService("db", { query: () => "result" });
    const db = registry.getService<{ query: () => string }>("db");
    expect(db?.query()).toBe("result");
  });

  it("lists all plugins with state", async () => {
    registry.register(createTestPlugin("a"));
    registry.register(createTestPlugin("b"));
    await registry.start("a");

    const list = registry.listPlugins();
    expect(list).toHaveLength(2);
    expect(list.find((p) => p.name === "a")?.state).toBe("started");
    expect(list.find((p) => p.name === "b")?.state).toBe("unloaded");
  });

  it("startAll and stopAll lifecycle", async () => {
    const a = createTestPlugin("x");
    const b = createTestPlugin("y");
    registry.register(a);
    registry.register(b);

    await registry.startAll();
    expect(a.started).toBe(true);
    expect(b.started).toBe(true);

    await registry.stopAll();
    expect(a.stopped).toBe(true);
    expect(b.stopped).toBe(true);
  });

  it("allows plugins to register tool contributions when toolRegistry is provided", async () => {
    const tools = new ToolRegistry();
    registry = new PluginRegistry({ toolRegistry: tools });
    const plugin: Plugin = {
      descriptor: {
        name: "tool-plugin",
        version: "1.0.0",
        provides: ["tools.echo"],
        permissions: ["tool.register"],
      },
      async init(ctx) {
        ctx.registerTool({
          definition: { name: "plugin_echo", description: "Echo from plugin", parameters: {} },
          execute: async () => "ok",
        });
      },
      async start() {},
      async stop() {},
    };

    registry.register(plugin);
    await registry.init("tool-plugin");

    expect(tools.listNames()).toContain("plugin_echo");
    const contributions = registry.listContributions();
    expect(contributions[0]?.manifest.kind).toBe("plugin");
    expect(contributions[0]?.migration.preferredPath).toBe("plugin");
  });

  it("denies undeclared runtime registration permissions", async () => {
    const tools = new ToolRegistry();
    registry = new PluginRegistry({ toolRegistry: tools });
    const plugin: Plugin = {
      descriptor: { name: "restricted-plugin", version: "1.0.0" },
      async init(ctx) {
        ctx.registerTool({
          definition: { name: "should_not_register", description: "", parameters: {} },
          execute: async () => "nope",
        });
      },
      async start() {},
      async stop() {},
    };

    registry.register(plugin);
    await expect(registry.init("restricted-plugin")).rejects.toThrow(
      'missing required permission "tool.register"',
    );
    expect(tools.listNames()).not.toContain("should_not_register");
  });
});
