/** memory_search tool — search the agent's long-term memory. Adapted from OpenClaw. */

import type { ToolHandler } from "../tool-registry.js";
import type { MemoryManager } from "../../core/memory/manager.js";
import { readStringParam, readNumberParam } from "./common.js";

export function createMemorySearchTool(getMemory: () => MemoryManager | null): ToolHandler {
  return {
    definition: {
      name: "memory_search",
      description:
        "搜索 Agent 的长期记忆。支持按关键词查询，返回相关记忆条目及相关性分数。" +
        "可用于回忆之前的对话要点、用户偏好、重要事实等。",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "搜索查询关键词",
          },
          limit: {
            type: "number",
            description: "最大返回数量，默认 10",
          },
        },
        required: ["query"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const query = readStringParam(args, "query");
      if (!query) return JSON.stringify({ error: "Missing 'query'" });

      const limit = readNumberParam(args, "limit", 10)!;

      try {
        const memory = getMemory();
        if (!memory) return JSON.stringify({ error: "Memory system not available" });

        const results = await memory.search(query, limit);
        return JSON.stringify({
          query,
          count: results.length,
          results: results.map((r) => ({
            key: r.entry.key,
            value: r.entry.value,
            tags: r.entry.tags,
            relevance: r.relevance,
            createdAt: r.entry.createdAt,
          })),
        });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
