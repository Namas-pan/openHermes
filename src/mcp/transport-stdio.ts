/** MCP stdio transport — JSON-RPC over subprocess stdin/stdout. */

import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import type { JsonRpcRequest, JsonRpcResponse } from "./types.js";

export class StdioTransport {
  private process: ChildProcess | null = null;
  private requestId = 0;
  private pending: Map<number, {
    resolve: (resp: JsonRpcResponse) => void;
    reject: (err: Error) => void;
  }> = new Map();

  async connect(config: {
    command: string;
    args?: string[];
    env?: Record<string, string>;
    cwd?: string;
  }): Promise<void> {
    this.process = spawn(config.command, config.args ?? [], {
      cwd: config.cwd,
      env: { ...process.env, ...config.env },
      stdio: ["pipe", "pipe", "pipe"],
    });

    if (!this.process.stdin || !this.process.stdout) {
      throw new Error("Failed to create stdio pipes");
    }

    const rl = createInterface({ input: this.process.stdout });
    rl.on("line", (line: string) => {
      this.handleLine(line);
    });

    this.process.stderr?.on("data", (data: Buffer) => {
      const msg = data.toString().trim();
      if (msg) console.error(`[mcp:stdio] stderr: ${msg.slice(0, 200)}`);
    });

    this.process.on("error", (err) => {
      console.error(`[mcp:stdio] process error: ${err.message}`);
    });

    this.process.on("exit", (code) => {
      if (code && code !== 0) {
        console.error(`[mcp:stdio] process exited with code ${code}`);
      }
      // Reject all pending requests
      for (const [, pending] of this.pending) {
        pending.reject(new Error(`MCP server process exited with code ${code}`));
      }
      this.pending.clear();
    });

    // Send initialize request
    await this.sendRequest("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "openhermes", version: "0.1.0" },
    });

    // Send initialized notification
    this.sendNotification("notifications/initialized", {});
  }

  async sendRequest(method: string, params?: Record<string, unknown>): Promise<JsonRpcResponse> {
    if (!this.process?.stdin) throw new Error("Not connected");

    const id = ++this.requestId;
    const request: JsonRpcRequest = {
      jsonrpc: "2.0",
      id,
      method,
      ...(params !== undefined ? { params } : {}),
    };

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const data = JSON.stringify(request) + "\n";
      this.process!.stdin!.write(data, (err) => {
        if (err) {
          this.pending.delete(id);
          reject(new Error(`Failed to write to MCP server: ${err.message}`));
        }
      });

      // Timeout after 30s
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`MCP request timeout: ${method}`));
        }
      }, 30_000);
    });
  }

  private sendNotification(method: string, params: Record<string, unknown>): void {
    if (!this.process?.stdin) return;
    const msg = JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n";
    this.process.stdin.write(msg);
  }

  private handleLine(line: string): void {
    try {
      const response = JSON.parse(line) as JsonRpcResponse;
      const pending = this.pending.get(response.id);
      if (pending) {
        this.pending.delete(response.id);
        if (response.error) {
          pending.reject(new Error(response.error.message));
        } else {
          pending.resolve(response);
        }
      }
    } catch {
      // Ignore non-JSON lines
    }
  }

  async close(): Promise<void> {
    if (this.process) {
      this.process.kill();
      this.process = null;
    }
    for (const [, pending] of this.pending) {
      pending.reject(new Error("Transport closed"));
    }
    this.pending.clear();
  }
}
