import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadPluginsFromDir, discoverAndRegister } from "../../src/plugins/loader.js";
import { PluginRegistry } from "../../src/plugins/registry.js";

describe("PluginLoader", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "oh-plugin-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("loads plugins described by plugin.json", async () => {
    const dir = join(root, "echo-plugin");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "plugin.json"),
      JSON.stringify({
        name: "echo-plugin",
        version: "0.1.0",
        description: "Manifest-backed plugin",
        entry: "./index.js",
        provides: ["tools.echo"],
        permissions: ["tool.register"],
      }),
    );
    writeFileSync(
      join(dir, "index.js"),
      `export default {
        descriptor: { name: "echo-plugin", version: "0.1.0" },
        async init() {},
        async start() {},
        async stop() {},
      };`,
    );

    const plugins = await loadPluginsFromDir(root);
    expect(plugins).toHaveLength(1);
    expect(plugins[0]?.descriptor.entry).toBe("./index.js");
    expect(plugins[0]?.descriptor.provides).toEqual(["tools.echo"]);
    expect(plugins[0]?.descriptor.permissions).toEqual(["tool.register"]);
  });

  it("registers discovered plugins with source metadata", async () => {
    const dir = join(root, "source-plugin");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "plugin.json"),
      JSON.stringify({
        name: "source-plugin",
        version: "0.1.0",
        entry: "./index.js",
      }),
    );
    writeFileSync(
      join(dir, "index.js"),
      `export default {
        descriptor: { name: "source-plugin", version: "0.1.0" },
        async init() {},
        async start() {},
        async stop() {},
      };`,
    );

    const registry = new PluginRegistry();
    const result = await discoverAndRegister(registry, { pluginDirs: [root] });

    expect(result.loaded).toBe(1);
    const contribution = registry.listContributions()[0];
    expect(contribution?.source.manifestFile).toContain("plugin.json");
    expect(contribution?.manifest.name).toBe("source-plugin");
  });
});
