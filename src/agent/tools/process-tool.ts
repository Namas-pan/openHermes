/** process tool — interactive process management.
 *
 * Start, interact with, and manage background processes.
 * Unlike exec (one-shot command), process runs persist and can be written to.
 */

import { spawn, type ChildProcess } from "node:child_process";
import type { ToolHandler } from "../tool-registry.js";
import { readStringParam } from "./common.js";

interface ManagedProcess {
  id: string;
  process: ChildProcess;
  command: string;
  stdout: string;
  stderr: string;
  status: "running" | "exited" | "killed";
  exitCode: number | null;
  startedAt: number;
  pid?: number;
}

const processes = new Map<string, ManagedProcess>();
const MAX_OUTPUT = 200_000;
const OUTPUT_TRUNCATE = 180_000;

function trimOutput(str: string): string {
  if (str.length > MAX_OUTPUT) {
    return str.slice(-OUTPUT_TRUNCATE);
  }
  return str;
}

export function createProcessTool(): ToolHandler {
  return {
    definition: {
      name: "process",
      description:
        "管理交互式后台进程。支持启动、写入 stdin、读取输出、终止进程。" +
        "与 exec 不同，进程是持久运行的，可以向其发送输入。" +
        "适用于需要交互的场景：REPL、长时间运行的服务、交互式 CLI 工具。",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["start", "write", "read", "kill", "list"],
            description: "操作：start=启动进程，write=写入 stdin，read=读取输出，kill=终止进程，list=列出所有进程",
          },
          command: {
            type: "string",
            description: "要执行的命令（start 操作需要）",
          },
          process_id: {
            type: "string",
            description: "进程 ID（write/read/kill 操作需要）",
          },
          input: {
            type: "string",
            description: "要写入 stdin 的内容（write 操作需要，自动追加换行）",
          },
        },
        required: ["action"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const action = readStringParam(args, "action");

      try {
        switch (action) {
          case "start":
            return handleStart(args);
          case "write":
            return handleWrite(args);
          case "read":
            return handleRead(args);
          case "kill":
            return handleKill(args);
          case "list":
            return handleList();
          default:
            return JSON.stringify({ error: `Unknown action: ${action}` });
        }
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}

function handleStart(args: Record<string, unknown>): string {
  const command = readStringParam(args, "command");
  if (!command) return JSON.stringify({ error: "Missing 'command'" });

  const id = `proc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  const isWindows = process.platform === "win32";
  const child = spawn(command, [], {
    shell: true,
    env: { ...process.env },
    stdio: ["pipe", "pipe", "pipe"],
    // On Windows, use cmd.exe; on Unix, use sh
    ...(isWindows ? { shell: "cmd.exe" } : {}),
  });

  const entry: ManagedProcess = {
    id,
    process: child,
    command,
    stdout: "",
    stderr: "",
    status: "running",
    exitCode: null,
    startedAt: Date.now(),
    pid: child.pid ?? undefined,
  };

  child.stdout?.on("data", (data: Buffer) => {
    entry.stdout = trimOutput(entry.stdout + data.toString());
  });

  child.stderr?.on("data", (data: Buffer) => {
    entry.stderr = trimOutput(entry.stderr + data.toString());
  });

  child.on("exit", (code) => {
    entry.status = "exited";
    entry.exitCode = code;
  });

  child.on("error", (err) => {
    entry.status = "exited";
    entry.stderr += `\n[Process error: ${err.message}]`;
  });

  processes.set(id, entry);

  // Give it a moment to start and capture initial output
  return JSON.stringify({
    status: "started",
    processId: id,
    pid: child.pid,
    command,
  });
}

function handleWrite(args: Record<string, unknown>): string {
  const processId = readStringParam(args, "process_id");
  const input = readStringParam(args, "input");
  if (!processId) return JSON.stringify({ error: "Missing 'process_id'" });
  if (input === undefined || input === null) return JSON.stringify({ error: "Missing 'input'" });

  const entry = processes.get(processId);
  if (!entry) return JSON.stringify({ error: "Process not found", processId });
  if (entry.status !== "running") return JSON.stringify({ error: "Process is not running", status: entry.status });

  const stdin = entry.process.stdin;
  if (!stdin || !stdin.writable) {
    return JSON.stringify({ error: "Process stdin is not available" });
  }

  stdin.write(input + "\n");

  return JSON.stringify({
    status: "written",
    processId,
    bytesWritten: Buffer.byteLength(input) + 1,
  });
}

function handleRead(args: Record<string, unknown>): string {
  const processId = readStringParam(args, "process_id");
  if (!processId) return JSON.stringify({ error: "Missing 'process_id'" });

  const entry = processes.get(processId);
  if (!entry) return JSON.stringify({ error: "Process not found", processId });

  return JSON.stringify({
    processId,
    status: entry.status,
    exitCode: entry.exitCode,
    pid: entry.pid,
    stdout: entry.stdout.slice(-50_000),
    stderr: entry.stderr.slice(-10_000),
  });
}

function handleKill(args: Record<string, unknown>): string {
  const processId = readStringParam(args, "process_id");
  if (!processId) return JSON.stringify({ error: "Missing 'process_id'" });

  const entry = processes.get(processId);
  if (!entry) return JSON.stringify({ error: "Process not found", processId });
  if (entry.status !== "running") return JSON.stringify({ status: "already_exited", processId });

  entry.process.kill("SIGTERM");
  entry.status = "killed";

  // Give it a moment, then force kill
  setTimeout(() => {
    if (entry.status === "killed") {
      try { entry.process.kill("SIGKILL"); } catch { /* already dead */ }
    }
  }, 3000);

  return JSON.stringify({ status: "killed", processId });
}

function handleList(): string {
  const list = Array.from(processes.values()).map((p) => ({
    id: p.id,
    command: p.command,
    status: p.status,
    pid: p.pid,
    exitCode: p.exitCode,
    startedAt: p.startedAt,
    elapsed: Math.round((Date.now() - p.startedAt) / 1000) + "s",
    outputSize: p.stdout.length + p.stderr.length,
  }));

  return JSON.stringify({ count: list.length, processes: list });
}
