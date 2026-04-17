/** subagent_kill tool — terminate a running sub-agent. */

import type { ToolHandler } from "../tool-registry.js";
import type { SubagentOrchestrator } from "../orchestrator.js";

export function createSubagentKillTool(
  orchestrator: SubagentOrchestrator,
  parentContextId: string,
): ToolHandler {
  return {
    definition: {
      name: "subagent_kill",
      description: "终止一个运行中的子 Agent",
      parameters: {
        type: "object",
        properties: {
          id: {
            type: "string",
            description: "要终止的子 Agent ID",
          },
        },
        required: ["id"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const id = args.id as string;
      if (!id) {
        return JSON.stringify({ error: "Missing 'id' parameter" });
      }

      const registry = orchestrator.getRegistry();
      const run = registry.get(id);

      if (!run) {
        return JSON.stringify({ error: `子 Agent ${id} 不存在` });
      }

      if (run.parentContextId !== parentContextId) {
        return JSON.stringify({ error: `无权操作子 Agent ${id}` });
      }

      if (run.status !== "running") {
        return JSON.stringify({
          id: run.id,
          status: run.status,
          message: `子 Agent 已是 ${run.status} 状态`,
        });
      }

      // Mark as failed with killed reason
      registry.fail(id, "被父 Agent 终止");

      return JSON.stringify({
        id: run.id,
        status: "terminated",
        task: run.task.slice(0, 200),
      });
    },
  };
}
