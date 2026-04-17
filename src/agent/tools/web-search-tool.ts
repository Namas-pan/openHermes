/** web_search tool — search the web using DuckDuckGo HTML. */

import type { ToolHandler } from "../tool-registry.js";
import { readStringParam, readNumberParam, truncate } from "./common.js";

const DEFAULT_MAX_RESULTS = 10;
const TIMEOUT_MS = 15_000;

export function createWebSearchTool(): ToolHandler {
  return {
    definition: {
      name: "web_search",
      description:
        "在网络上搜索信息。返回搜索结果的标题、链接和摘要。" +
        "可用于查询实时信息、技术文档、新闻等。",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "搜索查询关键词",
          },
          max_results: {
            type: "number",
            description: "最大返回结果数，默认 10",
          },
        },
        required: ["query"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const query = readStringParam(args, "query");
      if (!query) return JSON.stringify({ error: "Missing 'query'" });

      const maxResults = readNumberParam(args, "max_results", DEFAULT_MAX_RESULTS)!;
      const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

        const response = await fetch(url, {
          signal: controller.signal,
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; OpenHermes/0.1)",
          },
        });

        clearTimeout(timer);

        if (!response.ok) {
          return JSON.stringify({ error: `HTTP ${response.status}`, query });
        }

        const html = await response.text();
        const results = parseDuckDuckGoResults(html, maxResults);

        return JSON.stringify({
          query,
          count: results.length,
          results,
        });
      } catch (err) {
        if ((err as Error).name === "AbortError") {
          return JSON.stringify({ error: "Search timed out", query });
        }
        return JSON.stringify({ error: (err as Error).message, query });
      }
    },
  };
}

interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

function parseDuckDuckGoResults(html: string, max: number): SearchResult[] {
  const results: SearchResult[] = [];
  // DuckDuckGo HTML results are in <div class="result__body">
  const resultRegex = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRegex = /<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;

  let match: RegExpExecArray | null;
  const urls: Array<{ url: string; title: string }> = [];

  while ((match = resultRegex.exec(html)) !== null && urls.length < max) {
    const rawUrl = match[1]!;
    const title = stripTags(match[2]!);
    // DDG uses redirect URLs, extract the real URL
    const urlParam = new URL(rawUrl, "https://duckduckgo.com").searchParams.get("uddg") || rawUrl;
    urls.push({ url: urlParam, title });
  }

  // Re-parse for snippets in order
  const snippets: string[] = [];
  while ((match = snippetRegex.exec(html)) !== null && snippets.length < max) {
    snippets.push(stripTags(match[1]!));
  }

  for (let i = 0; i < urls.length; i++) {
    results.push({
      title: truncate(urls[i]!.title, 200),
      url: urls[i]!.url,
      snippet: truncate(snippets[i] || "", 300),
    });
  }

  return results;
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
}
