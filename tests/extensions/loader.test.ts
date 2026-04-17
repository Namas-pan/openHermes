import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExtensionLoader } from "../../src/extensions/loader.js";
import { ToolRegistry } from "../../src/agent/tool-registry.js";

function makeExt(
  dir: string,
  name: string,
  opts: { deps?: string[]; body?: string } = {},
): void {
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(
    join(dir, name, "extension.json"),
    JSON.stringify({
      name,
      version: "0.1.0",
      entry: "./index.js",
      dependencies: opts.deps ?? [],
    }),
  );
  const body =
    opts.body ??
    `export default {
      manifest: { name: ${JSON.stringify(name)}, version: "0.1.0", entry: "./index.js" },
      async activate(ctx) {
        ctx.registerTool({
          definition: { name: ${JSON.stringify(name)}, description: "", parameters: {} },
          execute: async () => "ok",
        });
      },
    };`;
  writeFileSync(join(dir, name, "index.js"), body);
}

describe("ExtensionLoader", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "oh-ext-"));
  });

  it("missing directory is a no-op", async () => {
    const loader = new ExtensionLoader(join(root, "nope"));
    await loader.load();
    expect(loader.size).toBe(0);
  });

  it("loads and activates a simple extension", async () => {
    makeExt(root, "ext-a");
    const reg = new ToolRegistry();
    const loader = new ExtensionLoader(root, { toolRegistry: reg });
    await loader.load();
    expect(loader.size).toBe(1);
    expect(reg.listNames()).toContain("ext-a");
    rmSync(root, { recursive: true, force: true });
  });

  it("respects dependency order (topo sort)", async () => {
    makeExt(root, "ext-b", { deps: ["ext-a"] });
    makeExt(root, "ext-a");
    const order: string[] = [];
    writeFileSync(
      join(root, "ext-a", "index.js"),
      `export default { manifest:{name:"ext-a",version:"0.1.0",entry:"./index.js"}, async activate(ctx){ ctx.log.info("a"); globalThis.__order=(globalThis.__order||[]).concat("a"); }};`,
    );
    writeFileSync(
      join(root, "ext-b", "index.js"),
      `export default { manifest:{name:"ext-b",version:"0.1.0",entry:"./index.js"}, async activate(ctx){ globalThis.__order=(globalThis.__order||[]).concat("b"); }};`,
    );
    (globalThis as Record<string, unknown>).__order = [];
    const loader = new ExtensionLoader(root);
    await loader.load();
    expect((globalThis as Record<string, unknown>).__order).toEqual(["a", "b"]);
    delete (globalThis as Record<string, unknown>).__order;
    void order;
    rmSync(root, { recursive: true, force: true });
  });

  it("isolates failure: bad ext does not break good ext", async () => {
    makeExt(root, "ext-good");
    makeExt(root, "ext-bad", {
      body: `export default { manifest:{name:"ext-bad",version:"0.1.0",entry:"./index.js"}, async activate(){ throw new Error("boom"); }};`,
    });
    const reg = new ToolRegistry();
    const loader = new ExtensionLoader(root, { toolRegistry: reg });
    await loader.load();
    expect(loader.size).toBe(1);
    expect(loader.listLoaded()[0]!.name).toBe("ext-good");
    rmSync(root, { recursive: true, force: true });
  });

  it("throws on invalid manifest during discovery but continues others", async () => {
    mkdirSync(join(root, "bad"), { recursive: true });
    writeFileSync(
      join(root, "bad", "extension.json"),
      JSON.stringify({ version: "0.1.0" }),
    );
    makeExt(root, "ext-ok");
    const reg = new ToolRegistry();
    const loader = new ExtensionLoader(root, { toolRegistry: reg });
    await loader.load();
    expect(loader.listLoaded().map((m) => m.name)).toEqual(["ext-ok"]);
    rmSync(root, { recursive: true, force: true });
  });

  it("deactivateAll calls deactivate and clears state", async () => {
    writeFileSync(
      join(
        (() => {
          mkdirSync(join(root, "ext-d"), { recursive: true });
          return root;
        })(),
        "ext-d",
        "extension.json",
      ),
      JSON.stringify({ name: "ext-d", version: "0.1.0", entry: "./index.js" }),
    );
    writeFileSync(
      join(root, "ext-d", "index.js"),
      `let called=false; export default { manifest:{name:"ext-d",version:"0.1.0",entry:"./index.js"}, async activate(){}, async deactivate(){ globalThis.__d=true; }};`,
    );
    const loader = new ExtensionLoader(root);
    await loader.load();
    await loader.deactivateAll();
    expect((globalThis as Record<string, unknown>).__d).toBe(true);
    expect(loader.size).toBe(0);
    delete (globalThis as Record<string, unknown>).__d;
    rmSync(root, { recursive: true, force: true });
  });

  it("exposes loaded extensions as unified contributions", async () => {
    makeExt(root, "ext-contrib");
    const loader = new ExtensionLoader(root, { toolRegistry: new ToolRegistry() });
    await loader.load();
    const contribution = loader.listContributions()[0];
    expect(contribution?.manifest.kind).toBe("extension");
    expect(contribution?.migration.preferredPath).toBe("plugin");
    expect(contribution?.status).toBe("loaded");
    rmSync(root, { recursive: true, force: true });
  });
});
