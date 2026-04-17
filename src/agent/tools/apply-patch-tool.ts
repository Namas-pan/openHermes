/** apply_patch tool — apply structured patches to files. Adapted from OpenClaw. */

import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { resolve, dirname } from "node:path";
import type { ToolHandler } from "../tool-registry.js";
import { readStringParam } from "./common.js";

interface Hunk {
  type: "add" | "delete" | "update";
  path: string;
  movePath?: string;
  context: Array<{ line: string; op: " " | "+" | "-" }>;
}

function parsePatchText(text: string): Hunk[] {
  const hunks: Hunk[] = [];
  const lines = text.split("\n");
  let i = 0;

  // Skip to Begin Patch
  while (i < lines.length && !lines[i]!.startsWith("*** Begin Patch")) i++;
  i++; // skip the Begin Patch line

  let current: Hunk | null = null;

  while (i < lines.length) {
    const line = lines[i]!;

    if (line.startsWith("*** End Patch") || line.startsWith("<<EOF") || line === "EOF") break;

    if (line.startsWith("*** Add File: ")) {
      if (current) hunks.push(current);
      current = { type: "add", path: line.slice(14).trim(), context: [] };
      i++; continue;
    }

    if (line.startsWith("*** Delete File: ")) {
      if (current) hunks.push(current);
      current = { type: "delete", path: line.slice(17).trim(), context: [] };
      i++; continue;
    }

    if (line.startsWith("*** Update File: ")) {
      if (current) hunks.push(current);
      current = { type: "update", path: line.slice(17).trim(), context: [] };
      i++; continue;
    }

    if (line.startsWith("*** Move to: ") && current) {
      current.movePath = line.slice(13).trim();
      i++; continue;
    }

    if (current && (line.startsWith("+") || line.startsWith("-") || line.startsWith(" ") || line.startsWith("@@"))) {
      if (line.startsWith("@@")) {
        // context header, skip
        i++; continue;
      }
      const op = line[0] === "+" ? "+" : line[0] === "-" ? "-" : " ";
      current.context.push({ line: line.slice(1), op });
      i++; continue;
    }

    i++;
  }

  if (current) hunks.push(current);
  return hunks;
}

function applyUpdateHunk(hunk: Hunk): string {
  const filePath = resolve(hunk.path);
  if (!existsSync(filePath)) return `File not found: ${filePath}`;

  const content = readFileSync(filePath, "utf-8");
  const fileLines = content.split("\n");

  // Build new content: match context lines and apply +/-
  const contextLines = hunk.context;

  // Simple approach: find the context in the file and replace
  // Collect the "keep" and "remove" lines to find the matching position
  const toMatch = contextLines.filter((c) => c.op === " " || c.op === "-").map((c) => c.line);

  if (toMatch.length === 0) {
    // Only additions — append to end
    return JSON.stringify({ error: "No context lines to match. Use file_write for appending." });
  }

  // Find matching position in file
  let matchIdx = -1;
  for (let f = 0; f <= fileLines.length - toMatch.length; f++) {
    let found = true;
    for (let t = 0; t < toMatch.length; t++) {
      if (fileLines[f + t]!.trim() !== toMatch[t]!.trim()) {
        found = false;
        break;
      }
    }
    if (found) { matchIdx = f; break; }
  }

  if (matchIdx === -1) {
    return `Context not found in file: ${filePath}`;
  }

  // Rebuild: keep everything before, apply hunk, keep everything after
  const result: string[] = [...fileLines.slice(0, matchIdx)];
  let ctxIdx = 0;
  for (const c of contextLines) {
    if (c.op === " ") {
      result.push(fileLines[matchIdx + ctxIdx]!);
      ctxIdx++;
    } else if (c.op === "-") {
      ctxIdx++; // skip this line (remove)
    } else if (c.op === "+") {
      result.push(c.line);
    }
  }
  result.push(...fileLines.slice(matchIdx + toMatch.length));

  writeFileSync(filePath, result.join("\n"), "utf-8");

  const destPath = hunk.movePath ? resolve(hunk.movePath) : filePath;
  if (hunk.movePath) {
    writeFileSync(destPath, result.join("\n"), "utf-8");
    rmSync(filePath);
  }

  return `Updated: ${destPath}`;
}

export function createApplyPatchTool(): ToolHandler {
  return {
    definition: {
      name: "apply_patch",
      description:
        "应用结构化补丁到文件。支持添加新文件、删除文件、更新文件内容。" +
        "补丁格式：以 *** Begin Patch 开始，*** End Patch 结束。" +
        "每个文件块以 *** Add File: / *** Delete File: / *** Update File: 开头。" +
        "上下文行以空格开头，新增行以 + 开头，删除行以 - 开头。" +
        "比 file_edit 更适合一次性修改多处内容。",
      parameters: {
        type: "object",
        properties: {
          input: {
            type: "string",
            description: "完整的补丁文本",
          },
        },
        required: ["input"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const input = readStringParam(args, "input");
      if (!input) return JSON.stringify({ error: "Missing 'input'" });

      try {
        const hunks = parsePatchText(input);
        if (!hunks.length) return JSON.stringify({ error: "No valid hunks found in patch" });

        const results: string[] = [];

        for (const hunk of hunks) {
          const resolved = resolve(hunk.path);

          if (hunk.type === "add") {
            const dir = dirname(resolved);
            if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
            const content = hunk.context.map((c) => c.line).join("\n");
            writeFileSync(resolved, content, "utf-8");
            results.push(`Added: ${resolved}`);
          } else if (hunk.type === "delete") {
            if (existsSync(resolved)) {
              rmSync(resolved);
              results.push(`Deleted: ${resolved}`);
            } else {
              results.push(`Not found (skip delete): ${resolved}`);
            }
          } else if (hunk.type === "update") {
            results.push(applyUpdateHunk(hunk));
          }
        }

        return JSON.stringify({ applied: results.length, results });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
