/** list_dir tool — list directory contents. Modeled after OpenClaw's ls approach. */

import { readdirSync, statSync } from "node:fs";
import { resolve, join } from "node:path";
import type { ToolHandler } from "../tool-registry.js";
import { readStringParam } from "./common.js";

export function createListDirTool(): ToolHandler {
  return {
    definition: {
      name: "list_dir",
      description:
        "列出指定目录下的文件和子目录。返回每个条目的名称、类型和大小。" +
        "不递归，只列一层。",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "目录路径，默认为当前工作目录",
          },
        },
        required: [],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const dirPath = readStringParam(args, "path", false) || process.cwd();
      const resolved = resolve(dirPath);

      try {
        const stat = statSync(resolved);
        if (!stat.isDirectory()) {
          return JSON.stringify({ error: "Path is not a directory", path: resolved });
        }

        const entries = readdirSync(resolved, { withFileTypes: true });
        const items = entries.map((entry) => {
          const fullPath = join(resolved, entry.name);
          try {
            const s = statSync(fullPath);
            return {
              name: entry.name,
              type: entry.isDirectory() ? "dir" : "file",
              size: s.size,
            };
          } catch {
            return {
              name: entry.name,
              type: entry.isDirectory() ? "dir" : "file",
              size: -1,
            };
          }
        });

        const dirs = items.filter((i) => i.type === "dir");
        const files = items.filter((i) => i.type === "file");

        return JSON.stringify({
          path: resolved,
          total: items.length,
          dirs: dirs.length,
          files: files.length,
          entries: items,
        });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
