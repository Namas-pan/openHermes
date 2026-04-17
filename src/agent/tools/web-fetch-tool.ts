/** web_fetch tool — fetch web page content. Modeled after OpenClaw's web_fetch tool. */

import type { ToolHandler } from "../tool-registry.js";
import { readStringParam, readNumberParam, truncate } from "./common.js";

const DEFAULT_MAX_CHARS = 50_000;
const DEFAULT_TIMEOUT_MS = 15_000;

export function createWebFetchTool(): ToolHandler {
  return {
    definition: {
      name: "web_fetch",
      description:
        "抓取指定 URL 的网页内容并返回正文。支持 HTML 和纯文本。" +
        "超时 15 秒，默认返回前 50000 字符。" +
        "只支持 http:// 和 https:// 协议。",
      parameters: {
        type: "object",
        properties: {
          url: {
            type: "string",
            description: "要抓取的完整 URL（http:// 或 https://）",
          },
          max_chars: {
            type: "number",
            description: "最大返回字符数，默认 50000",
          },
        },
        required: ["url"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const url = readStringParam(args, "url");
      if (!url) return JSON.stringify({ error: "Missing 'url'" });

      if (!url.startsWith("http://") && !url.startsWith("https://")) {
        return JSON.stringify({ error: "Only http:// and https:// URLs are supported" });
      }

      const maxChars = readNumberParam(args, "max_chars", DEFAULT_MAX_CHARS)!;

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

        const response = await fetch(url, {
          signal: controller.signal,
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; OpenHermes/0.1)",
            Accept: "text/html,text/plain,application/json,*/*",
          },
        });

        clearTimeout(timer);

        if (!response.ok) {
          return JSON.stringify({ error: `HTTP ${response.status} ${response.statusText}`, url });
        }

        const contentType = response.headers.get("content-type") || "";
        const text = await response.text();

        // Extract readable content from HTML
        let content = text;
        if (contentType.includes("html") || text.trim().startsWith("<")) {
          content = stripHtml(text);
        }

        return JSON.stringify({
          url,
          status: response.status,
          contentType,
          content: truncate(content, maxChars),
        });
      } catch (err) {
        if ((err as Error).name === "AbortError") {
          return JSON.stringify({ error: "Request timed out", url });
        }
        return JSON.stringify({ error: (err as Error).message, url });
      }
    },
  };
}

/** Basic HTML tag stripping — removes tags, decodes entities, collapses whitespace. */
function stripHtml(html: string): string {
  let text = html;
  // Remove script and style blocks
  text = text.replace(/<script[\s\S]*?<\/script>/gi, "");
  text = text.replace(/<style[\s\S]*?<\/style>/gi, "");
  // Remove HTML tags
  text = text.replace(/<[^>]+>/g, " ");
  // Decode common entities
  text = text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  text = text.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
  // Collapse whitespace
  text = text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return text;
}
