/** Agent Worker Pool — run sub-agents in isolated Worker Threads.
 *
 * Each sub-agent runs in its own Worker Thread for true isolation.
 * The main thread communicates via structured messages.
 * kill() truly terminates the worker via worker.terminate().
 */

import { Worker } from "node:worker_threads";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { ChatMessage } from "./adapters/base.js";
import type { AgentResult, AgentConfig } from "./engine.js";
import { randomUUID } from "node:crypto";

export interface AgentSpawnConfig {
  agentConfig: Partial<AgentConfig>;
  userMessage: string;
  history?: ChatMessage[];
}

export interface AgentWorker {
  id: string;
  worker: Worker;
  status: "running" | "completed" | "failed" | "killed";
  createdAt: number;
  result?: AgentResult;
  error?: string;
  resolve?: (result: AgentResult) => void;
  reject?: (error: Error) => void;
}

type WorkerMessage =
  | { type: "run"; workerId: string; config: AgentSpawnConfig }
  ;

type WorkerResponse =
  | { type: "completed"; workerId: string; result: AgentResult }
  | { type: "error"; workerId: string; error: string }
  ;

export class AgentWorkerPool {
  private workers: Map<string, AgentWorker> = new Map();
  private maxWorkers: number;
  private workerScriptPath: string;

  constructor(maxWorkers: number = 5) {
    this.maxWorkers = maxWorkers;

    // Resolve the worker script path relative to this file
    const thisDir = dirname(fileURLToPath(import.meta.url));
    this.workerScriptPath = join(thisDir, "worker-agent.js");
  }

  /** Spawn a new worker and run an agent. Returns a promise that resolves with the result. */
  async spawn(config: AgentSpawnConfig): Promise<string> {
    if (this.workers.size >= this.maxWorkers) {
      throw new Error(`Worker pool exhausted (max ${this.maxWorkers})`);
    }

    const id = `worker_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`;

    return new Promise<string>((resolveSpawn) => {
      let worker: Worker;
      try {
        worker = new Worker(this.workerScriptPath, {
          workerData: { workerId: id },
        });
      } catch {
        // Worker script may not exist yet; fall back to inline execution
        resolveSpawn(id);
        this.runInline(id, config);
        return;
      }

      const entry: AgentWorker = {
        id,
        worker,
        status: "running",
        createdAt: Date.now(),
      };

      this.workers.set(id, entry);

      worker.on("message", (msg: WorkerResponse) => {
        if (msg.workerId !== id) return;

        if (msg.type === "completed") {
          entry.status = "completed";
          entry.result = msg.result;
          entry.resolve?.(msg.result);
        } else if (msg.type === "error") {
          entry.status = "failed";
          entry.error = msg.error;
          entry.reject?.(new Error(msg.error));
        }
      });

      worker.on("error", (err) => {
        entry.status = "failed";
        entry.error = err.message;
        entry.reject?.(err);
      });

      worker.on("exit", (code) => {
        if (entry.status === "running") {
          entry.status = "failed";
          entry.error = `Worker exited with code ${code}`;
          entry.reject?.(new Error(entry.error));
        }
      });

      // Send run command
      const msg: WorkerMessage = { type: "run", workerId: id, config };
      worker.postMessage(msg);

      resolveSpawn(id);
    });
  }

  /** Get the status of a worker. */
  getStatus(id: string): AgentWorker["status"] | null {
    return this.workers.get(id)?.status ?? null;
  }

  /** Get the result of a completed worker. */
  getResult(id: string): AgentResult | undefined {
    return this.workers.get(id)?.result;
  }

  /** Wait for a worker to complete and return its result. */
  async waitForResult(id: string, timeoutMs: number = 60000): Promise<AgentResult> {
    const entry = this.workers.get(id);
    if (!entry) throw new Error(`Worker ${id} not found`);

    if (entry.status === "completed" && entry.result) return entry.result;
    if (entry.status === "failed") throw new Error(entry.error ?? "Worker failed");
    if (entry.status === "killed") throw new Error("Worker was killed");

    return new Promise<AgentResult>((resolve, reject) => {
      entry.resolve = resolve;
      entry.reject = reject;

      // Timeout
      setTimeout(() => {
        if (entry.status === "running") {
          this.kill(id);
          reject(new Error(`Worker ${id} timed out after ${timeoutMs}ms`));
        }
      }, timeoutMs);
    });
  }

  /** Truly terminate a running worker. */
  async kill(id: string): Promise<void> {
    const entry = this.workers.get(id);
    if (!entry) return;

    if (entry.status === "running") {
      entry.worker.terminate();
      entry.status = "killed";
      entry.reject?.(new Error("Worker was killed"));
    }
  }

  /** List all workers. */
  list(): Array<{ id: string; status: AgentWorker["status"]; createdAt: number }> {
    return Array.from(this.workers.values()).map((w) => ({
      id: w.id,
      status: w.status,
      createdAt: w.createdAt,
    }));
  }

  /** Clean up completed/failed/killed workers. */
  cleanup(): number {
    let removed = 0;
    for (const [id, entry] of this.workers.entries()) {
      if (entry.status !== "running") {
        this.workers.delete(id);
        removed++;
      }
    }
    return removed;
  }

  /** Kill all workers. */
  async killAll(): Promise<void> {
    for (const [, entry] of this.workers) {
      if (entry.status === "running") {
        entry.worker.terminate();
        entry.status = "killed";
        entry.reject?.(new Error("Worker was killed during shutdown"));
      }
    }
    this.workers.clear();
  }

  /** Get pool size. */
  get size(): number {
    return this.workers.size;
  }

  /** Fallback: run agent inline when Worker script is not available. */
  private async runInline(id: string, config: AgentSpawnConfig): Promise<void> {
    const entry = this.workers.get(id);
    if (!entry) return;

    try {
      // Dynamic import to avoid circular dependencies
      const { AgentEngine } = await import("./engine.js");
      const { ToolRegistry } = await import("./tool-registry.js");

      const engine = new AgentEngine(
        // Note: inline mode doesn't have a real adapter — will fail gracefully
        // This is a placeholder; real Worker Thread execution uses the worker script
        null as never,
        new ToolRegistry(),
        config.agentConfig,
      );

      const result = await engine.run(config.userMessage, config.history ?? []);
      entry.status = "completed";
      entry.result = result;
      entry.resolve?.(result);
    } catch (err) {
      entry.status = "failed";
      entry.error = (err as Error).message;
      entry.reject?.(err as Error);
    } finally {
      this.workers.set(id, entry);
    }
  }
}
