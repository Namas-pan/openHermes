/** sessions_history tool — get messages from a session. Adapted from OpenClaw. */

import type { ToolHandler } from "../tool-registry.js";
import type { Message } from "../../core/session/types.js";
import { readStringParam, readNumberParam } from "./common.js";

const MAX_MESSAGE_CONTENT = 4000;
const MAX_TOTAL_BYTES = 80000;

export function createSessionsHistoryTool(getStore: () => Promise<import("../../core/session/store.js").SessionStore>): ToolHandler {
  return {
    definition: {
      name: "sessions_history",
      description:
        "获取指定会话的消息历史。返回消息列表（角色、内容、时间戳）。" +
        "可用于查看其他会话的对话内容，或回顾某个会话的上下文。",
      parameters: {
        type: "object",
        properties: {
          session_id: {
            type: "string",
            description: "会话 ID",
          },
          limit: {
            type: "number",
            description: "最大消息数量，默认 50",
          },
          include_tools: {
            type: "boolean",
            description: "是否包含工具调用消息，默认 false",
          },
        },
        required: ["session_id"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const sessionId = readStringParam(args, "session_id");
      if (!sessionId) return JSON.stringify({ error: "Missing 'session_id'" });

      const limit = readNumberParam(args, "limit", 50)!;
      const includeTools = args.include_tools === true;

      try {
        const store = await getStore();
        const session = store.getSession(sessionId);
        if (!session) return JSON.stringify({ error: "Session not found", sessionId });

        let messages = store.getMessages(sessionId, limit, 0);

        // Strip tool messages unless requested
        if (!includeTools) {
          messages = messages.filter((m: Message) => m.role !== "tool" && !m.toolCallId);
        }

        // Sanitize: truncate long content, strip internal fields
        let totalBytes = 0;
        const sanitized = messages.map((m: Message) => {
          let content = m.content || "";
          if (content.length > MAX_MESSAGE_CONTENT) {
            content = content.slice(0, MAX_MESSAGE_CONTENT) + "... [truncated]";
          }
          totalBytes += content.length;
          return {
            role: m.role,
            content,
            timestamp: m.timestamp,
          };
        });

        // Hard cap on total size
        const truncated = totalBytes > MAX_TOTAL_BYTES;
        if (truncated) {
          let kept = 0;
          for (const m of sanitized) {
            kept += m.content.length;
            if (kept > MAX_TOTAL_BYTES) break;
          }
        }

        return JSON.stringify({
          sessionId,
          messageCount: sanitized.length,
          truncated,
          messages: sanitized,
        });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
