/** sessions_list tool — list all sessions. Adapted from OpenClaw. */

import type { ToolHandler } from "../tool-registry.js";
import type { Session } from "../../core/session/types.js";
import { readNumberParam } from "./common.js";

export function createSessionsListTool(getStore: () => Promise<import("../../core/session/store.js").SessionStore>): ToolHandler {
  return {
    definition: {
      name: "sessions_list",
      description:
        "列出所有会话。返回每个会话的 ID、用户、模型、消息数、创建时间等信息。" +
        "可限制返回数量。用于查看当前有哪些活跃或历史对话。",
      parameters: {
        type: "object",
        properties: {
          limit: {
            type: "number",
            description: "最大返回数量，默认 50",
          },
        },
        required: [],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const limit = readNumberParam(args, "limit", 50)!;
      try {
        const store = await getStore();
        const sessions = store.listSessions({ limit });
        return JSON.stringify({
          count: sessions.length,
          sessions: sessions.map((s: Session) => ({
            id: s.id,
            userId: s.userId,
            model: s.model,
            title: s.title,
            messageCount: s.messageCount,
            startedAt: s.startedAt,
            endedAt: s.endedAt,
          })),
        });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
