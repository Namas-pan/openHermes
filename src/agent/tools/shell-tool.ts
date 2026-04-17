/** exec tool — execute shell commands. Modeled after OpenClaw's exec tool. */

import { exec as nodeExec } from "node:child_process";
import type { ToolHandler } from "../tool-registry.js";
import { truncate, readStringParam, readNumberParam } from "./common.js";

const MAX_OUTPUT = 200_000;
const DEFAULT_TIMEOUT_MS = 30_000;

export function createShellTool(): ToolHandler {
  return {
    definition: {
      name: "exec",
      description:
        "在本地执行 shell 命令并返回 stdout 和 stderr。" +
        "支持所有标准命令（ls, cat, grep, find, python, node, git 等）。" +
        "超时 30 秒。返回 stdout、stderr 和 exitCode。" +
        "注意：这是一个强大但危险的工具，请谨慎使用。",
      parameters: {
        type: "object",
        properties: {
          command: {
            type: "string",
            description: "要执行的 shell 命令",
          },
          cwd: {
            type: "string",
            description: "工作目录，默认为项目根目录",
          },
          timeout: {
            type: "number",
            description: "超时毫秒数，默认 30000",
          },
        },
        required: ["command"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const command = readStringParam(args, "command");
      if (!command) return JSON.stringify({ error: "Missing 'command'" });

      // Deny obviously destructive commands
      const dangerousPatterns = [
        /\brm\s+(-rf?|-fr?)\s+\//i,
        /\bmkfs\b/i,
        /\bdd\s+if=/i,
        /\b:\(\)\{.*;\}\s*;/i,  // fork bomb
        />\s*\/dev\/sd/i,
        /\bshutdown\b/i,
        /\breboot\b/i,
        /\binit\s+[06]\b/i,
      ];
      for (const pat of dangerousPatterns) {
        if (pat.test(command)) {
          return JSON.stringify({ error: `Command denied: contains destructive pattern` });
        }
      }

      const cwd = readStringParam(args, "cwd", false) || process.cwd();
      const timeout = readNumberParam(args, "timeout", DEFAULT_TIMEOUT_MS)!;

      return new Promise((resolve) => {
        nodeExec(
          command,
          { cwd, timeout, maxBuffer: 1024 * 1024 },
          (error: Error | null, stdout: string, stderr: string) => {
            const out = truncate((stdout || ""), MAX_OUTPUT);
            const err = truncate((stderr || ""), MAX_OUTPUT);
            let exitCode = 0;
            if (error) {
              const execError = error as NodeJS.ErrnoException & { code?: number; killed?: boolean };
              exitCode = typeof execError.code === "number" ? execError.code : 1;
              if (execError.killed) {
                resolve(JSON.stringify({ stdout: out, stderr: err + "\n[Process killed: timeout]", exitCode }));
                return;
              }
            }
            resolve(JSON.stringify({ stdout: out, stderr: err, exitCode }));
          },
        );
      });
    },
  };
}
