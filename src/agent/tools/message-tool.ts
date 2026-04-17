/** message tool — send messages through channels. */

import type { ToolHandler } from "../tool-registry.js";
import type { ChannelRegistry } from "../../channels/registry.js";
import { readStringParam } from "./common.js";

export function createMessageTool(getChannelRegistry: () => ChannelRegistry | null): ToolHandler {
  return {
    definition: {
      name: "message",
      description:
        "通过已连接的渠道发送消息。支持 Telegram、Discord 等渠道。" +
        "可用于向指定聊天发送通知、回复用户消息等。",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["send", "list_channels"],
            description: "操作：send=发送消息，list_channels=列出可用渠道",
          },
          channel_id: {
            type: "string",
            description: "渠道 ID（如 telegram-main）",
          },
          chat_id: {
            type: "string",
            description: "目标聊天 ID（用户 ID 或群组 ID）",
          },
          text: {
            type: "string",
            description: "要发送的消息文本",
          },
        },
        required: ["action"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const registry = getChannelRegistry();
      const action = readStringParam(args, "action");

      if (action === "list_channels") {
        if (!registry) return JSON.stringify({ error: "Channel registry not available" });
        const channels = registry.listChannels();
        return JSON.stringify({
          count: channels.length,
          channels: channels.map((c) => ({
            id: c.id,
            platform: c.platform,
            connected: c.connected,
          })),
        });
      }

      if (action === "send") {
        if (!registry) return JSON.stringify({ error: "Channel registry not available" });

        const channelId = readStringParam(args, "channel_id");
        const chatId = readStringParam(args, "chat_id");
        const text = readStringParam(args, "text");

        if (!channelId) return JSON.stringify({ error: "Missing 'channel_id'" });
        if (!chatId) return JSON.stringify({ error: "Missing 'chat_id'" });
        if (!text) return JSON.stringify({ error: "Missing 'text'" });

        const sent = await registry.sendToChannel(channelId, chatId, text);
        return JSON.stringify({
          status: sent ? "sent" : "failed",
          channelId,
          chatId,
        });
      }

      return JSON.stringify({ error: `Unknown action: ${action}` });
    },
  };
}
