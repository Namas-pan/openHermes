/** todo_read tool — read current todo list. */

import type { ToolHandler } from "../tool-registry.js";
import type { TodoStore } from "../todo-store.js";

export function createTodoReadTool(store: TodoStore): ToolHandler {
  return {
    definition: {
      name: "todo_read",
      description: "读取当前任务列表，查看各任务的状态和进度。",
      parameters: {
        type: "object",
        properties: {
          format: {
            type: "string",
            enum: ["summary", "json"],
            description: "返回格式：summary=可读文本，json=结构化数据。默认 summary",
          },
        },
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const format = (args.format as string) ?? "summary";

      if (format === "json") {
        return JSON.stringify({ todos: store.list(), total: store.size });
      }

      return store.summary();
    },
  };
}
