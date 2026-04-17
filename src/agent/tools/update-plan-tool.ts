/** update_plan tool — track multi-step plan progress. */

import type { ToolHandler } from "../tool-registry.js";

interface PlanStep {
  step: string;
  status: "pending" | "in_progress" | "completed";
}

export function createUpdatePlanTool(): ToolHandler {
  return {
    definition: {
      name: "update_plan",
      description:
        "更新多步骤计划的进度。每个步骤有 pending/in_progress/completed 三种状态。" +
        "用于跟踪复杂任务的执行进度，方便用户了解当前状态。" +
        "同一时间只能有一个步骤处于 in_progress 状态。",
      parameters: {
        type: "object",
        properties: {
          explanation: {
            type: "string",
            description: "当前进度说明（可选）",
          },
          plan: {
            type: "array",
            description: "计划步骤列表",
            items: {
              type: "object",
              properties: {
                step: { type: "string", description: "步骤描述" },
                status: {
                  type: "string",
                  enum: ["pending", "in_progress", "completed"],
                  description: "步骤状态",
                },
              },
              required: ["step", "status"],
            },
          },
        },
        required: ["plan"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const plan = args.plan as PlanStep[] | undefined;
      if (!plan || !Array.isArray(plan)) {
        return JSON.stringify({ error: "Missing or invalid 'plan' array" });
      }

      // Validate steps
      const validStatuses = new Set(["pending", "in_progress", "completed"]);
      const inProgressCount = plan.filter((s) => s.status === "in_progress").length;

      for (const step of plan) {
        if (!step.step || typeof step.step !== "string") {
          return JSON.stringify({ error: "Each step must have a 'step' string" });
        }
        if (!validStatuses.has(step.status)) {
          return JSON.stringify({ error: `Invalid status: ${step.status}` });
        }
      }

      if (inProgressCount > 1) {
        return JSON.stringify({ error: "Only one step can be 'in_progress' at a time" });
      }

      const completed = plan.filter((s) => s.status === "completed").length;
      const explanation = args.explanation as string | undefined;

      return JSON.stringify({
        status: "updated",
        explanation: explanation || null,
        plan,
        progress: `${completed}/${plan.length} completed`,
      });
    },
  };
}
