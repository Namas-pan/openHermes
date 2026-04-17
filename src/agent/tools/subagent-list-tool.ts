/** subagent_list tool — list running and completed sub-agents. */

import type { ToolHandler } from "../tool-registry.js";
import type { SubagentOrchestrator } from "../orchestrator.js";

export function createSubagentListTool(
  orchestrator: SubagentOrchestrator,
  parentContextId: string,
): ToolHandler {
  return {
    definition: {
      name: "subagent_list",
      description: "列出当前 Agent 下所有运行中和已完成的子 Agent",
      parameters: {
        type: "object",
        properties: {
          includeCompleted: {
            type: "boolean",
            description: "是否包含已完成的，默认 false",
          },
        },
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const includeCompleted = (args.includeCompleted as boolean) ?? false;
      const registry = orchestrator.getRegistry();
      const allRuns = registry.getByParent(parentContextId);

      const runs = includeCompleted
        ? allRuns
        : allRuns.filter((r) => r.status === "running");

      return JSON.stringify({
        total: allRuns.length,
        running: allRuns.filter((r) => r.status === "running").length,
        subagents: runs.map((r) => ({
          id: r.id,
          status: r.status,
          task: r.task.slice(0, 200),
          depth: r.depth,
          startedAt: r.startedAt,
          completedAt: r.completedAt,
          ...(r.result ? { result: r.result.slice(0, 500) } : {}),
          ...(r.error ? { error: r.error } : {}),
        })),
      });
    },
  };
}
