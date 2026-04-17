/** browser tool v2 — CDP-based browser automation via Playwright.
 *
 * Replaces the lightweight fetch-based browser tool with real browser control.
 * Supports: start/stop browser, open pages, click, type, screenshot, snapshot, etc.
 */

import type { ToolHandler } from "../agent/tool-registry.js";
import type { BrowserService } from "./service.js";
import type { Page } from "playwright-core";
import { readStringParam } from "../agent/tools/common.js";

export function createBrowserToolV2(
  getService: () => BrowserService | null,
): ToolHandler {
  return {
    definition: {
      name: "browser",
      description:
        "浏览器自动化工具。可以启动真实的 Chrome/Edge 浏览器，打开网页，点击按钮，" +
        "输入文字，截图，获取页面内容等。支持完整的浏览器操作。" +
        "首次使用时浏览器会自动启动。",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["status", "start", "stop", "open", "tabs", "close", "navigate", "screenshot", "act", "snapshot"],
            description:
              "操作：status=状态，start=启动浏览器，stop=关闭浏览器，" +
              "open=打开网页，tabs=列出标签页，close=关闭标签页，" +
              "navigate=导航到 URL，screenshot=截图，" +
              "act=交互操作(click/type/press/evaluate)，snapshot=获取页面文本",
          },
          url: {
            type: "string",
            description: "URL（open/navigate 操作）",
          },
          target_id: {
            type: "string",
            description: "目标标签页 ID 或 URL 片段（close/navigate/screenshot/act/snapshot 可选）",
          },
          kind: {
            type: "string",
            enum: ["click", "type", "press", "evaluate", "wait"],
            description: "act 子操作类型",
          },
          selector: {
            type: "string",
            description: "CSS 选择器（act 操作）",
          },
          text: {
            type: "string",
            description: "输入文本（type 操作）或按钮文字（click 操作）",
          },
          key: {
            type: "string",
            description: "按键名称（press 操作），如 Enter、Tab、Escape",
          },
          code: {
            type: "string",
            description: "JavaScript 代码（evaluate 操作）",
          },
          time_ms: {
            type: "number",
            description: "等待毫秒数（wait 操作）",
          },
        },
        required: ["action"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const action = readStringParam(args, "action");

      try {
        switch (action) {
          case "status": return await handleStatus();
          case "start": return await handleStart();
          case "stop": return await handleStop();
          case "open": return await handleOpen(args);
          case "tabs": return await handleTabs();
          case "close": return await handleClose(args);
          case "navigate": return await handleNavigate(args);
          case "screenshot": return await handleScreenshot(args);
          case "act": return await handleAct(args);
          case "snapshot": return await handleSnapshot(args);
          default: return JSON.stringify({ error: `Unknown action: ${action}` });
        }
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };

  // ── Action handlers ──

  async function getServiceOrThrow(): Promise<BrowserService> {
    const service = getService();
    if (!service) throw new Error("Browser service not available");
    return service;
  }

  async function handleStatus(): Promise<string> {
    const service = await getServiceOrThrow();
    return JSON.stringify(service.getStatus());
  }

  async function handleStart(): Promise<string> {
    const service = await getServiceOrThrow();
    const result = await service.start();
    return JSON.stringify({ status: "started", cdpPort: result.cdpPort, executable: result.exe });
  }

  async function handleStop(): Promise<string> {
    const service = await getServiceOrThrow();
    await service.stop();
    return JSON.stringify({ status: "stopped" });
  }

  async function handleOpen(args: Record<string, unknown>): Promise<string> {
    const url = readStringParam(args, "url");
    if (!url) return JSON.stringify({ error: "Missing 'url'" });

    const service = await getServiceOrThrow();
    const page = await service.openPage(url);
    const title = await page.title().catch(() => "");

    return JSON.stringify({
      status: "opened",
      url: page.url(),
      title,
    });
  }

  async function handleTabs(): Promise<string> {
    const service = await getServiceOrThrow();
    const pages = await service.getPages();

    const tabs = await Promise.all(
      pages.map(async (page: Page, i: number) => {
        const title = await page.title().catch(() => "");
        return { index: i, url: page.url(), title };
      }),
    );

    return JSON.stringify({ count: tabs.length, tabs });
  }

  async function handleClose(args: Record<string, unknown>): Promise<string> {
    const service = await getServiceOrThrow();
    const targetId = readStringParam(args, "target_id");
    const pages = await service.getPages();

    let page: Page;
    if (targetId) {
      const found = pages.find((p: Page) => p.url().includes(targetId));
      if (!found) return JSON.stringify({ error: "Tab not found" });
      page = found;
    } else {
      if (pages.length === 0) return JSON.stringify({ error: "No tabs to close" });
      page = pages[pages.length - 1]!;
    }

    await page.close();
    return JSON.stringify({ status: "closed", url: page.url() });
  }

  async function handleNavigate(args: Record<string, unknown>): Promise<string> {
    const url = readStringParam(args, "url");
    if (!url) return JSON.stringify({ error: "Missing 'url'" });

    const service = await getServiceOrThrow();
    const page = await service.getPage(readStringParam(args, "target_id") ?? undefined);

    await page.goto(url, { timeout: 30_000, waitUntil: "domcontentloaded" });
    const title = await page.title().catch(() => "");

    return JSON.stringify({ status: "navigated", url: page.url(), title });
  }

  async function handleScreenshot(args: Record<string, unknown>): Promise<string> {
    const service = await getServiceOrThrow();
    const page = await service.getPage(readStringParam(args, "target_id") ?? undefined);

    const buffer = await page.screenshot({ type: "png", fullPage: false });
    const base64 = buffer.toString("base64");
    const title = await page.title().catch(() => "");

    return JSON.stringify({
      status: "screenshot",
      url: page.url(),
      title,
      imageBase64: base64,
      imageType: "png",
      sizeBytes: buffer.length,
      note: "Image captured. Display to user if they want to see it.",
    });
  }

  async function handleAct(args: Record<string, unknown>): Promise<string> {
    const kind = readStringParam(args, "kind");
    if (!kind) return JSON.stringify({ error: "Missing 'kind' for act action" });

    const service = await getServiceOrThrow();
    const page = await service.getPage(readStringParam(args, "target_id") ?? undefined);

    switch (kind) {
      case "click": {
        const selector = readStringParam(args, "selector");
        const text = readStringParam(args, "text");

        if (selector) {
          await page.click(selector, { timeout: 10_000 });
        } else if (text) {
          // Click by visible text
          await page.getByText(text, { exact: false }).first().click({ timeout: 10_000 });
        } else {
          return JSON.stringify({ error: "Provide 'selector' or 'text' for click" });
        }

        await page.waitForTimeout(500);
        return JSON.stringify({ status: "clicked", selector: selector || `text="${text}"`, url: page.url() });
      }

      case "type": {
        const selector = readStringParam(args, "selector");
        const text = readStringParam(args, "text");
        if (!text) return JSON.stringify({ error: "Missing 'text' for type" });

        if (selector) {
          await page.fill(selector, text, { timeout: 10_000 });
        } else {
          await page.keyboard.type(text, { delay: 50 });
        }

        return JSON.stringify({ status: "typed", text: text.slice(0, 200) });
      }

      case "press": {
        const key = readStringParam(args, "key");
        if (!key) return JSON.stringify({ error: "Missing 'key' for press" });

        await page.keyboard.press(key);
        await page.waitForTimeout(300);
        return JSON.stringify({ status: "pressed", key });
      }

      case "evaluate": {
        const code = readStringParam(args, "code");
        if (!code) return JSON.stringify({ error: "Missing 'code' for evaluate" });

        const result = await page.evaluate(code);
        const resultStr = typeof result === "object"
          ? JSON.stringify(result, null, 2)?.slice(0, 5000)
          : String(result).slice(0, 5000);

        return JSON.stringify({ status: "evaluated", result: resultStr });
      }

      case "wait": {
        const timeMs = args.time_ms as number | undefined;
        const selector = readStringParam(args, "selector");

        if (selector) {
          await page.waitForSelector(selector, { timeout: 15_000 });
        } else if (timeMs) {
          await page.waitForTimeout(timeMs);
        } else {
          return JSON.stringify({ error: "Provide 'selector' or 'time_ms' for wait" });
        }

        return JSON.stringify({ status: "waited", url: page.url() });
      }

      default:
        return JSON.stringify({ error: `Unknown act kind: ${kind}` });
    }
  }

  async function handleSnapshot(args: Record<string, unknown>): Promise<string> {
    const service = await getServiceOrThrow();
    const page = await service.getPage(readStringParam(args, "target_id") ?? undefined);

    // Get page text content via JS evaluation
    const jsCode = `(() => { const els = document.querySelectorAll('script, style, nav, footer, noscript'); els.forEach(e => e.remove()); return document.body?.innerText ?? ''; })()`;
    const text = await page.evaluate(jsCode).catch(() => "") as string;

    const title = await page.title().catch(() => "");

    return JSON.stringify({
      status: "snapshot",
      url: page.url(),
      title,
      text: text.slice(0, 30_000),
      truncated: text.length > 30_000,
    });
  }
}
