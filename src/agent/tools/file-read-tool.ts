/** file_read tool — read file contents. Modeled after OpenClaw's read tool. */

import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { ToolHandler } from "../tool-registry.js";
import { readStringParam, readNumberParam, validateFilePath } from "./common.js";

const MAX_FILE_SIZE = 2 * 1024 * 1024;
const DEFAULT_LIMIT = 2000;

export function createFileReadTool(): ToolHandler {
  return {
    definition: {
      name: "file_read",
      description:
        "读取指定文件的内容（文本文件）。支持指定行号范围。" +
        "可用于查看源码、配置文件、日志等。不支持读取目录。",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "文件的绝对路径或相对路径",
          },
          offset: {
            type: "number",
            description: "起始行号（从 0 开始），默认 0",
          },
          limit: {
            type: "number",
            description: "最大读取行数，默认 2000",
          },
        },
        required: ["path"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const filePath = readStringParam(args, "path");
      if (!filePath) return JSON.stringify({ error: "Missing 'path'" });

      const resolved = resolve(filePath);

      // Validate path is within allowed workspace
      const pathError = validateFilePath(resolved);
      if (pathError) return JSON.stringify({ error: pathError });

      try {
        const stat = statSync(resolved);
        if (stat.isDirectory()) {
          return JSON.stringify({ error: "Path is a directory, use list_dir instead" });
        }
        if (stat.size > MAX_FILE_SIZE) {
          return JSON.stringify({ error: `File too large: ${stat.size} bytes (max ${MAX_FILE_SIZE})` });
        }

        const content = readFileSync(resolved, "utf-8");
        const lines = content.split("\n");
        const offset = readNumberParam(args, "offset", 0)!;
        const limit = readNumberParam(args, "limit", DEFAULT_LIMIT)!;
        const sliced = lines.slice(offset, offset + limit);

        return JSON.stringify({
          path: resolved,
          totalLines: lines.length,
          range: `${offset}-${offset + sliced.length - 1}`,
          content: sliced.join("\n"),
        });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
