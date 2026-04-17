/** spawn tool — create a sub-agent to handle a sub-task. */

import type { ToolHandler } from "../tool-registry.js";
import type { SubagentOrchestrator } from "../orchestrator.js";

export function createSpawnTool(
  orchestrator: SubagentOrchestrator,
  parentContextId: string,
  depth: number,
): ToolHandler {
  return {
    definition: {
      name: "spawn",
      description:
        "派生一个子 Agent 来并行处理子任务。子 Agent 拥有独立的上下文和工具集。" +
        "mode=sync 时等待完成并返回结果，mode=async 时立即返回 ID 供后续查询。默认 sync。",
      parameters: {
        type: "object",
        properties: {
          task: {
            type: "string",
            description: "子 Agent 的任务描述，应清晰具体",
          },
          model: {
            type: "string",
            description: "可选，指定子 Agent 使用的模型（provider/model-id 格式）",
          },
          mode: {
            type: "string",
            enum: ["sync", "async"],
            description: "sync=等待完成返回结果，async=立即返回 ID。默认 sync",
          },
        },
        required: ["task"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const task = args.task as string;
      const mode = (args.mode as "sync" | "async") ?? "sync";
      const model = args.model as string | undefined;

      if (!task || typeof task !== "string") {
        return JSON.stringify({ error: "Missing or invalid 'task' parameter" });
      }

      try {
        const run = await orchestrator.spawn(parentContextId, depth, task, {
          mode,
          model,
        });

        if (run.status === "completed") {
          return JSON.stringify({
            id: run.id,
            status: run.status,
            result: run.result,
            usage: run.usage,
          });
        }

        if (run.status === "failed" || run.status === "timeout") {
          return JSON.stringify({
            id: run.id,
            status: run.status,
            error: run.error,
          });
        }

        // async mode — still running
        return JSON.stringify({
          id: run.id,
          status: run.status,
          message: `子 Agent ${run.id} 已启动，使用 subagent_list 查看进度`,
        });
      } catch (err) {
        return JSON.stringify({
          error: `spawn 失败: ${(err as Error).message}`,
        });
      }
    },
  };
}
