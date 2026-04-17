/** memory_get tool — retrieve a specific memory entry. Adapted from OpenClaw. */

import type { ToolHandler } from "../tool-registry.js";
import type { MemoryManager } from "../../core/memory/manager.js";
import { readStringParam } from "./common.js";

export function createMemoryGetTool(getMemory: () => MemoryManager | null): ToolHandler {
  return {
    definition: {
      name: "memory_get",
      description:
        "获取指定 ID 的记忆条目。返回完整的 key、value、tags 等信息。" +
        "通常在 memory_search 找到条目后，用它来获取完整内容。",
      parameters: {
        type: "object",
        properties: {
          id: {
            type: "string",
            description: "记忆条目的 ID",
          },
        },
        required: ["id"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const id = readStringParam(args, "id");
      if (!id) return JSON.stringify({ error: "Missing 'id'" });

      try {
        const memory = getMemory();
        if (!memory) return JSON.stringify({ error: "Memory system not available" });

        const entry = await memory.read(id);
        if (!entry) return JSON.stringify({ error: "Memory entry not found", id });

        return JSON.stringify({
          id: entry.id,
          key: entry.key,
          value: entry.value,
          tags: entry.tags,
          sessionId: entry.sessionId,
          createdAt: entry.createdAt,
          updatedAt: entry.updatedAt,
        });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
