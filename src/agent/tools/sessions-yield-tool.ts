/** sessions_yield tool — yield a result back to a parent session or caller. */

import type { ToolHandler } from "../tool-registry.js";
import { readStringParam } from "./common.js";

let yieldCallback: ((message?: string) => Promise<void>) | null = null;

/** Set the yield callback for the current agent context. */
export function setYieldCallback(cb: ((message?: string) => Promise<void>) | null): void {
  yieldCallback = cb;
}

export function createSessionsYieldTool(): ToolHandler {
  return {
    definition: {
      name: "sessions_yield",
      description:
        "将当前会话的结果返回给调用方（父会话）。" +
        "通常在 spawned 会话中使用，用于将处理结果传递回原始会话。",
      parameters: {
        type: "object",
        properties: {
          message: {
            type: "string",
            description: "要返回的消息内容",
          },
        },
        required: [],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const message = readStringParam(args, "message") ?? "";

      if (!yieldCallback) {
        return JSON.stringify({ status: "no_listener", message: "No yield callback registered" });
      }

      try {
        await yieldCallback(message || undefined);
        return JSON.stringify({ status: "yielded", message: message.slice(0, 500) });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
