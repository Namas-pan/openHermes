/** memory_write tool — write a new memory entry. */

import type { ToolHandler } from "../tool-registry.js";
import type { MemoryManager } from "../../core/memory/manager.js";
import { readStringParam } from "./common.js";

export function createMemoryWriteTool(
  getMemoryManager: () => MemoryManager | null,
): ToolHandler {
  return {
    definition: {
      name: "memory_write",
      description:
        "写入一条新的记忆条目。记忆会持久化保存，可被后续对话检索。" +
        "用于记住用户偏好、重要事实、任务上下文等信息。每条记忆有 key（标题）、value（内容）和 tags（标签）。",
      parameters: {
        type: "object",
        properties: {
          key: {
            type: "string",
            description: "记忆的键/标题，用于检索时的匹配",
          },
          value: {
            type: "string",
            description: "记忆的内容",
          },
          tags: {
            type: "array",
            description: "标签列表，用于分类（可选）",
            items: { type: "string" },
          },
        },
        required: ["key", "value"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const manager = getMemoryManager();
      if (!manager) return JSON.stringify({ error: "Memory manager not available" });

      const key = readStringParam(args, "key");
      const value = readStringParam(args, "value");
      if (!key) return JSON.stringify({ error: "Missing 'key'" });
      if (!value) return JSON.stringify({ error: "Missing 'value'" });

      const tags = Array.isArray(args.tags) ? args.tags as string[] : undefined;

      try {
        const entry = await manager.write({ key, value, tags });
        return JSON.stringify({
          status: "written",
          id: entry.id,
          key: entry.key,
          tags: entry.tags,
        });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
