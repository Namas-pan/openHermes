/** sessions_send tool — send a message to another session. Adapted from OpenClaw. */

import type { ToolHandler } from "../tool-registry.js";
import { readStringParam } from "./common.js";

export function createSessionsSendTool(
  getStore: () => Promise<import("../../core/session/store.js").SessionStore>,
): ToolHandler {
  return {
    definition: {
      name: "sessions_send",
      description:
        "向指定会话发送一条消息并等待 AI 回复。" +
        "可用于跨会话通信，例如让 AI 主动联系其他用户的对话。" +
        "返回目标会话中 AI 的回复内容。",
      parameters: {
        type: "object",
        properties: {
          session_id: {
            type: "string",
            description: "目标会话 ID",
          },
          message: {
            type: "string",
            description: "要发送的消息内容",
          },
        },
        required: ["session_id", "message"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const sessionId = readStringParam(args, "session_id");
      const message = readStringParam(args, "message");
      if (!sessionId) return JSON.stringify({ error: "Missing 'session_id'" });
      if (!message) return JSON.stringify({ error: "Missing 'message'" });

      try {
        const store = await getStore();

        // Verify session exists
        const session = store.getSession(sessionId);
        if (!session) return JSON.stringify({ error: "Session not found", sessionId });

        // Append user message to target session
        store.appendMessage(sessionId, { role: "user", content: message });

        return JSON.stringify({
          status: "sent",
          sessionId,
          messageCount: session.messageCount + 1,
          note: "Message appended to session. The session's next agent run will see this message.",
        });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
