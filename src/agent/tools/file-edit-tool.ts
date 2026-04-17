/** file_edit tool — apply line-based edits to a file. Modeled after OpenClaw's edit tool. */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ToolHandler } from "../tool-registry.js";
import { readStringParam, validateFilePath } from "./common.js";

export function createFileEditTool(): ToolHandler {
  return {
    definition: {
      name: "file_edit",
      description:
        "对文件进行精确的行替换编辑。指定要替换的旧文本和新文本，" +
        "工具会在文件中查找并替换。支持指定替换次数。" +
        "比 file_write 更安全，适合修改已有文件。",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "文件的绝对路径或相对路径",
          },
          old_text: {
            type: "string",
            description: "要被替换的原文本（必须精确匹配）",
          },
          new_text: {
            type: "string",
            description: "替换后的新文本",
          },
          replace_all: {
            type: "boolean",
            description: "是否替换所有匹配项，默认 false（只替换第一个）",
          },
        },
        required: ["path", "old_text", "new_text"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const filePath = readStringParam(args, "path");
      const oldText = readStringParam(args, "old_text");
      const newText = readStringParam(args, "new_text");
      if (!filePath) return JSON.stringify({ error: "Missing 'path'" });
      if (oldText === undefined || oldText === null) return JSON.stringify({ error: "Missing 'old_text'" });

      const resolved = resolve(filePath);

      // Validate path is within allowed workspace
      const pathError = validateFilePath(resolved);
      if (pathError) return JSON.stringify({ error: pathError });

      try {
        const content = readFileSync(resolved, "utf-8");
        const replaceAll = args.replace_all === true;

        if (!content.includes(oldText)) {
          return JSON.stringify({ error: "old_text not found in file", path: resolved });
        }

        const occurrences = content.split(oldText).length - 1;
        let newContent: string;

        if (replaceAll) {
          newContent = content.replaceAll(oldText, newText!);
        } else {
          const idx = content.indexOf(oldText);
          newContent = content.slice(0, idx) + newText + content.slice(idx + oldText.length);
        }

        writeFileSync(resolved, newContent, "utf-8");

        return JSON.stringify({
          path: resolved,
          replacements: replaceAll ? occurrences : 1,
          totalOccurrences: occurrences,
        });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
