/** file_write tool — write content to file. Modeled after OpenClaw's write tool. */

import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import type { ToolHandler } from "../tool-registry.js";
import { readStringParam, validateFilePath } from "./common.js";

const MAX_WRITE_SIZE = 2 * 1024 * 1024;

export function createFileWriteTool(): ToolHandler {
  return {
    definition: {
      name: "file_write",
      description:
        "将内容写入文件。如果文件存在则覆盖，不存在则创建（含中间目录）。" +
        "可用于创建新文件、修改配置等。",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "文件的绝对路径或相对路径",
          },
          content: {
            type: "string",
            description: "要写入的内容",
          },
          append: {
            type: "boolean",
            description: "是否追加模式（在文件末尾追加），默认 false（覆盖）",
          },
        },
        required: ["path", "content"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const filePath = readStringParam(args, "path");
      const content = readStringParam(args, "content");
      if (!filePath) return JSON.stringify({ error: "Missing 'path'" });
      if (content === undefined || content === null) return JSON.stringify({ error: "Missing 'content'" });

      if (content.length > MAX_WRITE_SIZE) {
        return JSON.stringify({ error: `Content too large: ${content.length} chars (max ${MAX_WRITE_SIZE})` });
      }

      const resolved = resolve(filePath);

      // Validate path is within allowed workspace
      const pathError = validateFilePath(resolved);
      if (pathError) return JSON.stringify({ error: pathError });

      const dir = dirname(resolved);
      const existed = existsSync(resolved);

      try {
        if (!existsSync(dir)) {
          mkdirSync(dir, { recursive: true });
        }

        const append = args.append === true;
        if (append && existed) {
          const existing = readFileSync(resolved, "utf-8");
          writeFileSync(resolved, existing + content, "utf-8");
        } else {
          writeFileSync(resolved, content, "utf-8");
        }

        const lines = content.split("\n").length;
        return JSON.stringify({
          path: resolved,
          action: existed ? (append ? "appended" : "overwritten") : "created",
          lines,
          bytes: Buffer.byteLength(content, "utf-8"),
        });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
