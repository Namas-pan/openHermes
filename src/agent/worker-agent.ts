/** Worker Agent — runs inside a Worker Thread.
 *
 * Receives agent configuration from the main thread,
 * creates an AgentEngine, runs it, and posts back the result.
 */

import { parentPort, workerData } from "node:worker_threads";
import type { AgentSpawnConfig } from "./worker-pool.js";

async function main(): Promise<void> {
  if (!parentPort) {
    throw new Error("This script must be run as a Worker Thread");
  }

  const { workerId } = workerData as { workerId: string };

  parentPort.on("message", async (msg: { type: string; workerId: string; config: AgentSpawnConfig }) => {
    if (msg.type !== "run" || msg.workerId !== workerId) return;

    try {
      // Worker Thread agent execution requires adapter serialization
      // which is a complex problem (adapters contain HTTP clients, API keys, etc.)
      // The inline fallback in AgentWorkerPool handles this case.
      parentPort!.postMessage({
        type: "error",
        workerId,
        error: "Worker Thread agent execution requires adapter serialization (not yet implemented). Use inline mode.",
      });
    } catch (err) {
      parentPort!.postMessage({
        type: "error",
        workerId,
        error: (err as Error).message,
      });
    }
  });
}

main().catch((err) => {
  if (parentPort) {
    parentPort.postMessage({
      type: "error",
      workerId: workerData?.workerId ?? "unknown",
      error: (err as Error).message,
    });
  }
});
