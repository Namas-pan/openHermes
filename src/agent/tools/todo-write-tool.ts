/** todo_write tool — create or update todo items. */

import type { ToolHandler } from "../tool-registry.js";
import type { TodoStore } from "../todo-store.js";

export function createTodoWriteTool(store: TodoStore): ToolHandler {
  return {
    definition: {
      name: "todo_write",
      description:
        "创建或更新任务列表项。可以创建新任务、更新状态、或删除任务。" +
        "用于跟踪复杂任务的多步骤进度。",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["create", "update", "delete", "clear"],
            description: "操作类型",
          },
          id: {
            type: "string",
            description: "任务 ID（update/delete 时必填）",
          },
          content: {
            type: "string",
            description: "任务内容（create 时必填，update 时可选）",
          },
          status: {
            type: "string",
            enum: ["pending", "in_progress", "completed"],
            description: "任务状态（create/update 时可选）",
          },
          activeForm: {
            type: "string",
            description: "进行中描述（可选）",
          },
        },
        required: ["action"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const action = args.action as string;

      switch (action) {
        case "create": {
          const content = args.content as string;
          if (!content) return JSON.stringify({ error: "Missing 'content'" });
          const status = (args.status as TodoStore extends { create: (a: string, s?: infer S) => unknown } ? S : never) ?? "pending";
          const item = store.create(content, status);
          return JSON.stringify({ id: item.id, content: item.content, status: item.status });
        }

        case "update": {
          const id = args.id as string;
          if (!id) return JSON.stringify({ error: "Missing 'id'" });
          const updated = store.update(id, {
            content: args.content as string | undefined,
            status: args.status as "pending" | "in_progress" | "completed" | undefined,
            activeForm: args.activeForm as string | undefined,
          });
          if (!updated) return JSON.stringify({ error: `Task ${id} not found` });
          return JSON.stringify({ id: updated.id, content: updated.content, status: updated.status });
        }

        case "delete": {
          const id = args.id as string;
          if (!id) return JSON.stringify({ error: "Missing 'id'" });
          const removed = store.remove(id);
          return JSON.stringify({ deleted: removed, id });
        }

        case "clear": {
          store.clear();
          return JSON.stringify({ cleared: true });
        }

        default:
          return JSON.stringify({ error: `Unknown action: ${action}` });
      }
    },
  };
}
