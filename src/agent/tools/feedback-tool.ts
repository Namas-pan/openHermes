/** feedback tool — request user feedback for the learning system. */

import type { ToolHandler } from "../tool-registry.js";
import { readStringParam } from "./common.js";

export function createFeedbackTool(): ToolHandler {
  return {
    definition: {
      name: "feedback",
      description:
        "向用户请求对当前对话的反馈（满意度评价）。用于自学习系统收集显式反馈，以改进后续对话质量。" +
        "调用后会生成一个反馈请求，应向用户展示并等待用户回复。",
      parameters: {
        type: "object",
        properties: {
          message: {
            type: "string",
            description: "向用户展示的反馈请求消息（可选，有默认文案）",
          },
        },
        required: [],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const customMessage = readStringParam(args, "message");
      const message = customMessage ?? "请问您对本次回答是否满意？请回复 👍（满意）或 👎（不满意）";

      return JSON.stringify({
        type: "feedback_request",
        message,
        note: "请向用户展示此消息，等待用户的反馈信号（👍/👎），然后通过 feedback 工具或 API 记录结果。",
      });
    },
  };
}
