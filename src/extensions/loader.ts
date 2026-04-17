/** ExtensionLoader — 扫描 extensions/*，拓扑排序后 activate. */

import { readdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Extension, ExtensionContext, ExtensionManifest } from "./types.js";
import type { ToolRegistry, ToolHandler } from "../agent/tool-registry.js";
import type { ModelAdapter } from "../agent/adapters/base.js";
import type { ChannelAdapter } from "../channels/base.js";
import {
  describeExtensionContribution,
  type ContributionRecord,
} from "../capabilities/contributions.js";
import { log } from "../utils/logger.js";

export interface ExtensionLoaderDeps {
  toolRegistry?: ToolRegistry;
  adapters?: Map<string, ModelAdapter>;
  channels?: Map<string, ChannelAdapter>;
}

interface LoadedExtension {
  manifest: ExtensionManifest;
  dir: string;
  instance: Extension;
}

export class ExtensionLoader {
  private rootDir: string;
  private deps: ExtensionLoaderDeps;
  private loaded: Map<string, LoadedExtension> = new Map();

  constructor(rootDir: string, deps: ExtensionLoaderDeps = {}) {
    this.rootDir = resolve(rootDir);
    this.deps = deps;
  }

  async load(): Promise<void> {
    let entries: string[];
    try {
      entries = await readdir(this.rootDir);
    } catch {
      return;
    }

    // 1. 扫描所有清单
    const discovered: Array<{ manifest: ExtensionManifest; dir: string }> = [];
    for (const entry of entries) {
      const dir = join(this.rootDir, entry);
      try {
        const s = await stat(dir);
        if (!s.isDirectory()) continue;
        const manifestRaw = await readFile(
          join(dir, "extension.json"),
          "utf8",
        );
        const manifest = JSON.parse(manifestRaw) as ExtensionManifest;
        validateManifest(manifest);
        discovered.push({ manifest, dir });
      } catch (err) {
        log.warn(`extension discovery skipped ${dir}`, String(err));
      }
    }

    // 2. 拓扑排序
    const ordered = topoSort(discovered);

    // 3. 动态 import + activate，失败隔离
    for (const { manifest, dir } of ordered) {
      try {
        const mod = await import(
          pathToFileURL(join(dir, manifest.entry)).href
        );
        const instance = (mod.default ?? mod) as Extension;
        if (!instance || typeof instance.activate !== "function") {
          throw new Error("extension entry must export Extension with activate()");
        }
        await instance.activate(this.buildContext(manifest.name));
        this.loaded.set(manifest.name, { manifest, dir, instance });
        log.info(`extension loaded: ${manifest.name}@${manifest.version}`);
      } catch (err) {
        log.error(`extension activate failed: ${manifest.name}`, String(err));
      }
    }
  }

  async deactivateAll(): Promise<void> {
    for (const [name, { instance }] of this.loaded) {
      try {
        if (instance.deactivate) await instance.deactivate();
      } catch (err) {
        log.error(`extension deactivate failed: ${name}`, String(err));
      }
    }
    this.loaded.clear();
  }

  listLoaded(): ExtensionManifest[] {
    return Array.from(this.loaded.values()).map((e) => e.manifest);
  }

  listContributions(): ContributionRecord[] {
    return Array.from(this.loaded.values()).map((entry) =>
      describeExtensionContribution({
        manifest: entry.manifest,
        source: {
          rootDir: this.rootDir,
          dir: entry.dir,
          manifestFile: join(entry.dir, "extension.json"),
        },
      }),
    );
  }

  get size(): number {
    return this.loaded.size;
  }

  private buildContext(extName: string): ExtensionContext {
    const { toolRegistry, adapters, channels } = this.deps;
    return {
      registerTool: (h: ToolHandler) => {
        if (!toolRegistry) throw new Error("toolRegistry not provided");
        toolRegistry.register(h);
      },
      registerAdapter: (a: ModelAdapter) => {
        if (!adapters) throw new Error("adapters map not provided");
        adapters.set(a.provider, a);
      },
      registerChannel: (c: ChannelAdapter) => {
        if (!channels) throw new Error("channels map not provided");
        channels.set(c.id, c);
      },
      log: {
        info: (m, d) => log.info(`[${extName}] ${m}`, d),
        warn: (m, d) => log.warn(`[${extName}] ${m}`, d),
        error: (m, d) => log.error(`[${extName}] ${m}`, d),
      },
    };
  }
}

function validateManifest(m: ExtensionManifest): void {
  if (!m.name) throw new Error("extension manifest missing name");
  if (!m.version) throw new Error("extension manifest missing version");
  if (!m.entry) throw new Error(`extension "${m.name}" missing entry`);
}

function topoSort(
  items: Array<{ manifest: ExtensionManifest; dir: string }>,
): Array<{ manifest: ExtensionManifest; dir: string }> {
  const byName = new Map(items.map((i) => [i.manifest.name, i]));
  const result: typeof items = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();

  const visit = (name: string, stack: string[]): void => {
    if (visited.has(name)) return;
    if (visiting.has(name)) {
      throw new Error(
        `extension circular dependency: ${[...stack, name].join(" -> ")}`,
      );
    }
    const item = byName.get(name);
    if (!item) return; // 依赖不存在，跳过（活性验证交给 activate）
    visiting.add(name);
    for (const dep of item.manifest.dependencies ?? []) {
      visit(dep, [...stack, name]);
    }
    visiting.delete(name);
    visited.add(name);
    result.push(item);
  };

  for (const { manifest } of items) visit(manifest.name, []);
  return result;
}
