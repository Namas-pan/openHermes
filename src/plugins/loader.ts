/** Plugin loader — dynamic plugin discovery and loading.
 *
 * Supports loading plugins from:
 * 1. Direct registration (programmatic)
 * 2. Directory scanning (auto-discovery)
 */

import { readdirSync, existsSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import type { Plugin, PluginDescriptor } from "./types.js";
import { PluginRegistry } from "./registry.js";

export interface LoaderOptions {
  /** Directories to scan for plugins */
  pluginDirs?: string[];
}

interface PluginManifest extends PluginDescriptor {
  entry: string;
}

function validateManifest(manifest: PluginManifest): void {
  if (!manifest.name) throw new Error("plugin manifest missing name");
  if (!manifest.version) throw new Error("plugin manifest missing version");
  if (!manifest.entry) throw new Error(`plugin "${manifest.name}" missing entry`);
}

function applyDescriptor(plugin: Plugin, descriptor: PluginDescriptor): Plugin {
  (plugin as { descriptor: PluginDescriptor }).descriptor = descriptor;
  return plugin;
}

/** Load plugins from directory. Looks for index.ts/js files in subdirectories. */
export async function loadPluginsFromDir(dir: string): Promise<Plugin[]> {
  const plugins: Plugin[] = [];

  if (!existsSync(dir)) return plugins;

  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;

    const pluginDir = join(dir, entry.name);
    const manifestPath = resolve(pluginDir, "plugin.json");
    const manifest = existsSync(manifestPath)
      ? (JSON.parse(readFileSync(manifestPath, "utf8")) as PluginManifest)
      : null;
    if (manifest) validateManifest(manifest);

    const indexPaths = manifest
      ? [resolve(pluginDir, manifest.entry)]
      : [
          resolve(pluginDir, "index.js"),
          resolve(pluginDir, "index.ts"),
        ];

    for (const indexPath of indexPaths) {
      if (existsSync(indexPath)) {
        try {
          const mod = await import(indexPath);
          const plugin = mod.default ?? mod.plugin;
          if (plugin && typeof plugin === "object" && "descriptor" in plugin) {
            if (manifest) {
              const descriptor: PluginDescriptor = {
                ...manifest,
                ...(plugin as Plugin).descriptor,
                entry: manifest.entry,
                provides: (plugin as Plugin).descriptor.provides ?? manifest.provides,
                dependencies: (plugin as Plugin).descriptor.dependencies ?? manifest.dependencies,
              };
              plugins.push(applyDescriptor(plugin as Plugin, descriptor));
            } else {
              plugins.push(plugin as Plugin);
            }
          }
        } catch (err) {
          console.warn(`Failed to load plugin from ${indexPath}:`, err);
        }
        break;
      }
    }
  }

  return plugins;
}

/** Discover and register plugins from configured directories. */
export async function discoverAndRegister(
  registry: PluginRegistry,
  options?: LoaderOptions,
): Promise<{ loaded: number; failed: number }> {
  let loaded = 0;
  let failed = 0;

  const dirs = options?.pluginDirs ?? [];
  for (const dir of dirs) {
    const plugins = await loadPluginsFromDir(dir);
    for (const plugin of plugins) {
      try {
        registry.register(plugin, {
          rootDir: resolve(dir),
          dir: resolve(dir, plugin.descriptor.name),
          manifestFile: existsSync(resolve(dir, plugin.descriptor.name, "plugin.json"))
            ? resolve(dir, plugin.descriptor.name, "plugin.json")
            : null,
        });
        loaded++;
      } catch {
        failed++;
      }
    }
  }

  return { loaded, failed };
}
