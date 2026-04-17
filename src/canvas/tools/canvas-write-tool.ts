/** canvas_write tool — write HTML/image content for visual display. */

import type { ToolHandler } from "../../agent/tool-registry.js";
import type { CanvasHost } from "../host.js";

export function createCanvasWriteTool(canvasHost: CanvasHost): ToolHandler {
  return {
    definition: {
      name: "canvas_write",
      description:
        "将 HTML 或图片内容写入 Canvas 服务器，返回可访问的 URL。" +
        "用于生成可视化图表、交互式页面、报告等。",
      parameters: {
        type: "object",
        properties: {
          filename: {
            type: "string",
            description: "文件名（如 report.html, chart.svg）",
          },
          content: {
            type: "string",
            description: "文件内容（HTML/SVG/文本）",
          },
        },
        required: ["filename", "content"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const filename = args.filename as string;
      const content = args.content as string;

      if (!filename || !content) {
        return JSON.stringify({ error: "Missing filename or content" });
      }

      const url = canvasHost.write(filename, content);
      return JSON.stringify({ url, filename });
    },
  };
}
