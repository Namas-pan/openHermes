/** subagents tool — manage spawned sub-agents (list, kill, steer). */

import type { ToolHandler } from "../tool-registry.js";
import type { AgentWorkerPool } from "../worker-pool.js";
import { readStringParam } from "./common.js";

export function createSubagentsTool(getPool: () => AgentWorkerPool | null): ToolHandler {
  return {
    definition: {
      name: "subagents",
      description:
        "管理子代理。支持查看运行中的子代理、终止子代理、向子代理发送消息。" +
        "子代理是在后台运行的任务，用于并行处理。",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["list", "kill", "status"],
            description: "操作：list=列出所有子代理，kill=终止子代理，status=查看单个子代理状态",
          },
          target: {
            type: "string",
            description: "目标子代理 ID（kill/status 操作需要），kill 时可用 'all' 终止全部",
          },
        },
        required: ["action"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const pool = getPool();
      if (!pool) return JSON.stringify({ error: "Worker pool not available" });

      const action = readStringParam(args, "action");

      try {
        switch (action) {
          case "list": {
            const workers = pool.list();
            return JSON.stringify({
              count: workers.length,
              workers: workers.map((w) => ({
                id: w.id,
                status: w.status,
                createdAt: w.createdAt,
                elapsed: Math.round((Date.now() - w.createdAt) / 1000) + "s",
              })),
            });
          }

          case "status": {
            const target = readStringParam(args, "target");
            if (!target) return JSON.stringify({ error: "Missing 'target' for status action" });

            const status = pool.getStatus(target);
            if (!status) return JSON.stringify({ error: "Worker not found", target });

            const result = pool.getResult(target);
            return JSON.stringify({
              id: target,
              status,
              result: result ? {
                turns: result.turns,
                content: result.content?.slice(0, 2000),
                usage: result.usage,
                finished: result.finished,
              } : null,
            });
          }

          case "kill": {
            const target = readStringParam(args, "target");
            if (!target) return JSON.stringify({ error: "Missing 'target' for kill action" });

            if (target === "all" || target === "*") {
              await pool.killAll();
              return JSON.stringify({ status: "killed_all" });
            }

            const status = pool.getStatus(target);
            if (!status) return JSON.stringify({ error: "Worker not found", target });

            await pool.kill(target);
            return JSON.stringify({ status: "killed", target });
          }

          default:
            return JSON.stringify({ error: `Unknown action: ${action}` });
        }
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
