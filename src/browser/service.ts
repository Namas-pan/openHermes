/** Browser service — manages Chrome lifecycle via CDP + Playwright.
 *
 * Launches Chrome with --remote-debugging-port, connects via playwright-core,
 * and provides page management for the browser tool.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import type { Browser, Page } from "playwright-core";
import { chromium } from "playwright-core";
import { findBrowser, DEFAULT_CDP_PORT, type BrowserExecutable } from "./find-chrome.js";

export interface BrowserServiceOptions {
  cdpPort?: number;
  headless?: boolean;
  executablePath?: string;
  noSandbox?: boolean;
}

export class BrowserService {
  private browser: Browser | null = null;
  private chromeProc: ChildProcess | null = null;
  private exe: BrowserExecutable | null = null;
  private cdpPort: number;
  private headless: boolean;
  private noSandbox: boolean;
  private customPath?: string;
  private userDataDir: string;
  private running = false;

  constructor(opts?: BrowserServiceOptions) {
    this.cdpPort = opts?.cdpPort ?? DEFAULT_CDP_PORT;
    this.headless = opts?.headless ?? false;
    this.noSandbox = opts?.noSandbox ?? false;
    this.customPath = opts?.executablePath;
    this.userDataDir = join(homedir(), ".openhermes", "browser", "user-data");
  }

  /** Start Chrome and connect via CDP. */
  async start(): Promise<{ cdpPort: number; exe: string }> {
    if (this.running && this.browser) {
      return { cdpPort: this.cdpPort, exe: this.exe?.path ?? "unknown" };
    }

    // Find browser executable
    this.exe = findBrowser(this.customPath);
    if (!this.exe) {
      throw new Error(
        "No Chromium-based browser found. Install Chrome, Edge, or Chromium, " +
        "or set browser.executablePath in config."
      );
    }

    // Build Chrome launch args
    const isWsl = process.platform === "linux" && existsSync("/mnt/c");
    const args = [
      `--remote-debugging-port=${this.cdpPort}`,
    ];

    // WSL2: Chrome binds to localhost on Windows, which is unreachable from WSL.
    // Bind to 0.0.0.0 so WSL can connect via Windows host IP.
    if (isWsl && this.exe.path.endsWith(".exe")) {
      args.push("--remote-debugging-address=0.0.0.0");
    }

    args.push(
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-sync",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-features=Translate,MediaRouter",
      "--password-store=basic",
    );

    if (this.headless) {
      args.push("--headless=new", "--disable-gpu");
    }
    if (this.noSandbox || isWsl) {
      args.push("--no-sandbox", "--disable-setuid-sandbox");
    }
    if (process.platform === "linux") {
      args.push("--disable-dev-shm-usage");
    }

    // Ensure user data dir exists
    if (!existsSync(this.userDataDir)) {
      mkdirSync(this.userDataDir, { recursive: true });
    }

    // For WSL + Windows Chrome, convert user-data-dir to Windows path
    if (isWsl && this.exe.path.endsWith(".exe")) {
      try {
        const { execSync: exec } = await import("node:child_process");
        const winPath = exec(`wslpath -w "${this.userDataDir}"`, { encoding: "utf-8" }).trim();
        args.push(`--user-data-dir=${winPath}`);
      } catch {
        args.push(`--user-data-dir=${this.userDataDir}`);
      }
    } else {
      args.push(`--user-data-dir=${this.userDataDir}`);
    }

    // Spawn Chrome
    // WSL: Windows .exe needs to be spawned via the exe directly (WSL interop)
    this.chromeProc = spawn(this.exe.path, args, {
      stdio: "ignore",
      detached: process.platform !== "win32",
    });

    this.chromeProc.on("error", (err) => {
      console.error(`[browser] Chrome process error: ${err.message}`);
      this.running = false;
    });

    this.chromeProc.on("exit", (code) => {
      console.log(`[browser] Chrome exited with code ${code}`);
      this.running = false;
      this.browser = null;
      this.chromeProc = null;
    });

    // Don't let Chrome keep the process alive
    if (this.chromeProc.pid && process.platform !== "win32") {
      try { this.chromeProc.unref(); } catch { /* ok */ }
    }

    // Wait for CDP to become ready
    await this.waitForCdp();

    // Connect via Playwright
    await this.connect();

    this.running = true;
    console.log(`[browser] Started ${this.exe.kind} on CDP port ${this.cdpPort}`);

    return { cdpPort: this.cdpPort, exe: this.exe.path };
  }

  /** Connect Playwright to already-running Chrome via CDP. */
  private async connect(): Promise<void> {
    const wsEndpoint = await this.getWsEndpoint();
    this.browser = await chromium.connectOverCDP(wsEndpoint, {
      timeout: 10_000,
    });
  }

  /** Ensure browser is running and connected, auto-start if needed. */
  async ensureConnected(): Promise<Browser> {
    if (this.browser && this.browser.isConnected()) {
      return this.browser;
    }
    await this.start();
    return this.browser!;
  }

  /** Stop the browser. */
  async stop(): Promise<void> {
    try {
      if (this.browser) {
        await this.browser.close().catch(() => {});
        this.browser = null;
      }
    } catch { /* ignore */ }

    if (this.chromeProc && this.chromeProc.pid) {
      try {
        this.chromeProc.kill("SIGTERM");
        // Force kill after 5s
        setTimeout(() => {
          try { this.chromeProc?.kill("SIGKILL"); } catch { /* dead */ }
        }, 5000);
      } catch { /* already dead */ }
      this.chromeProc = null;
    }

    this.running = false;
    console.log("[browser] Stopped");
  }

  /** Get browser status. */
  getStatus(): {
    running: boolean;
    connected: boolean;
    cdpPort: number;
    exe: string | null;
    pages: number;
  } {
    const contexts = this.browser?.contexts() ?? [];
    const pages = contexts.reduce((sum, ctx) => sum + ctx.pages().length, 0);

    return {
      running: this.running,
      connected: this.browser?.isConnected() ?? false,
      cdpPort: this.cdpPort,
      exe: this.exe?.path ?? null,
      pages,
    };
  }

  /** Get all open pages. */
  async getPages(): Promise<Page[]> {
    const browser = await this.ensureConnected();
    return browser.contexts().flatMap((ctx) => ctx.pages());
  }

  /** Open a new page and navigate to URL. */
  async openPage(url: string): Promise<Page> {
    const browser = await this.ensureConnected();
    const context = browser.contexts()[0] ?? await browser.newContext();
    const page = await context.newPage();
    await page.goto(url, { timeout: 30_000, waitUntil: "domcontentloaded" });
    return page;
  }

  /** Get or create a page, optionally filtered by URL or title. */
  async getPage(targetId?: string): Promise<Page> {
    const browser = await this.ensureConnected();
    const pages = browser.contexts().flatMap((ctx) => ctx.pages());

    if (targetId) {
      // Try to find by URL or title
      const found = pages.find((p) =>
        p.url().includes(targetId) || (targetId.length > 10)
      );
      if (found) return found;
    }

    // Default: return first page or create new one
    if (pages.length > 0) return pages[0]!;
    const context = browser.contexts()[0] ?? await browser.newContext();
    return await context.newPage();
  }

  // ── Private helpers ──

  /** Get the CDP base URL (handles WSL2 host IP). */
  private getCdpBaseUrl(): string {
    const isWsl = process.platform === "linux" && existsSync("/mnt/c");
    if (isWsl && this.exe?.path.endsWith(".exe")) {
      try {
        const resolv = readFileSync("/etc/resolv.conf", "utf-8");
        const match = resolv.match(/nameserver\s+(\S+)/);
        if (match) return `http://${match[1]}:${this.cdpPort}`;
      } catch { /* fall through */ }
    }
    return `http://127.0.0.1:${this.cdpPort}`;
  }

  private async waitForCdp(maxRetries = 30, intervalMs = 500): Promise<void> {
    const baseUrl = this.getCdpBaseUrl();
    for (let i = 0; i < maxRetries; i++) {
      try {
        const resp = await fetch(`${baseUrl}/json/version`);
        if (resp.ok) return;
      } catch {
        // Not ready yet
      }
      await new Promise((r) => setTimeout(r, intervalMs));
    }
    throw new Error(`Chrome CDP not reachable after ${maxRetries * intervalMs / 1000}s on port ${this.cdpPort}`);
  }

  private async getWsEndpoint(): Promise<string> {
    const baseUrl = this.getCdpBaseUrl();
    const resp = await fetch(`${baseUrl}/json/version`);
    const data = await resp.json() as { webSocketDebuggerUrl?: string };
    if (!data.webSocketDebuggerUrl) {
      throw new Error("No webSocketDebuggerUrl in CDP response");
    }

    // In WSL2, the wsUrl returned by Chrome will have 127.0.0.1 or 0.0.0.0,
    // which is unreachable from WSL. Replace with the actual host IP.
    const isWsl = process.platform === "linux" && existsSync("/mnt/c");
    if (isWsl && this.exe?.path.endsWith(".exe")) {
      try {
        const resolv = readFileSync("/etc/resolv.conf", "utf-8");
        const match = resolv.match(/nameserver\s+(\S+)/);
        if (match) {
          return data.webSocketDebuggerUrl
            .replace(/127\.0\.0\.1/g, match[1])
            .replace(/0\.0\.0\.0/g, match[1]);
        }
      } catch { /* fall through */ }
    }

    return data.webSocketDebuggerUrl;
  }
}
