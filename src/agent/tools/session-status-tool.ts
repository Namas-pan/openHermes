/** session_status tool — inspect session state and details. */

import type { ToolHandler } from "../tool-registry.js";
import { readStringParam, readNumberParam } from "./common.js";

export function createSessionStatusTool(
  getStore: () => Promise<import("../../core/session/store.js").SessionStore>,
): ToolHandler {
  return {
    definition: {
      name: "session_status",
      description:
        "查看指定会话的详细状态，包括消息数、token 使用量、创建/结束时间等。" +
        "也可列出最近的会话摘要。",
      parameters: {
        type: "object",
        properties: {
          session_id: {
            type: "string",
            description: "会话 ID。留空则返回最近的会话列表。",
          },
          limit: {
            type: "number",
            description: "列出会话时的最大数量，默认 10",
          },
        },
        required: [],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const sessionId = readStringParam(args, "session_id");

      try {
        const store = await getStore();

        if (sessionId) {
          // Get specific session details
          const session = store.getSession(sessionId);
          if (!session) return JSON.stringify({ error: "Session not found", sessionId });

          // Get recent messages summary
          const messages = store.getMessages(sessionId, 5, 0);
          const recentMsgs = messages.map((m: { role: string; content: string | null; timestamp: number }) => ({
            role: m.role,
            content: (m.content || "").slice(0, 200),
            timestamp: m.timestamp,
          }));

          return JSON.stringify({
            session: {
              id: session.id,
              source: session.source,
              userId: session.userId,
              model: session.model,
              title: session.title,
              startedAt: session.startedAt,
              endedAt: session.endedAt,
              endReason: session.endReason,
              messageCount: session.messageCount,
              toolCallCount: session.toolCallCount,
              inputTokens: session.inputTokens,
              outputTokens: session.outputTokens,
              estimatedCostUsd: session.estimatedCostUsd,
            },
            recentMessages: recentMsgs,
          });
        }

        // List recent sessions
        const limit = readNumberParam(args, "limit", 10)!;
        const sessions = store.listSessions({ limit });

        return JSON.stringify({
          count: sessions.length,
          sessions: sessions.map((s: { id: string; source: string; title: string | null; messageCount: number; startedAt: number; endedAt: number | null; model: string | null }) => ({
            id: s.id,
            source: s.source,
            title: s.title,
            messageCount: s.messageCount,
            model: s.model,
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
