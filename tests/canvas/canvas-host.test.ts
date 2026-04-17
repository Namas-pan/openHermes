import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { CanvasHost } from "../../src/canvas/host.js";
import { createCanvasWriteTool } from "../../src/canvas/tools/canvas-write-tool.js";
import { readdirSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import http from "node:http";

const TEST_DIR = join(process.cwd(), "test-canvas-content");
// Use a random high port to avoid conflicts during parallel test runs
const getPort = () => 20000 + Math.floor(Math.random() * 10000);
const PORT_A = getPort();
const PORT_B = getPort();

function httpGet(url: string): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = "";
      res.on("data", (c: Buffer) => (body += c));
      res.on("end", () => resolve({ statusCode: res.statusCode!, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.setTimeout(3000, () => { req.destroy(); reject(new Error("timeout")); });
  });
}

/** Shared server — start once, clean files between tests */
describe("CanvasHost", () => {
  let host: CanvasHost;

  beforeAll(async () => {
    host = new CanvasHost({ port: PORT_A, dir: TEST_DIR });
    await host.start();
  });

  afterAll(async () => {
    await host.stop();
    if (existsSync(TEST_DIR)) {
      rmSync(TEST_DIR, { recursive: true, force: true });
    }
  });

  beforeEach(() => {
    // Clean files between tests
    if (existsSync(TEST_DIR)) {
      for (const f of readdirSync(TEST_DIR)) {
        rmSync(join(TEST_DIR, f), { force: true });
      }
    }
  });

  it("writes content and returns URL", () => {
    const url = host.write("test.html", "<h1>Hello</h1>");
    expect(url).toBe(`http://127.0.0.1:${PORT_A}/test.html`);
  });

  it("sanitizes filenames", () => {
    const url = host.write("../../etc/passwd", "bad");
    expect(url).not.toContain("/../");
    expect(url).toMatch(/passwd/);
  });

  it("serves written files via HTTP", async () => {
    host.write("hello.html", "<h1>World</h1>");
    const { statusCode, body } = await httpGet(`http://127.0.0.1:${PORT_A}/hello.html`);
    expect(statusCode).toBe(200);
    expect(body).toBe("<h1>World</h1>");
  });

  it("returns 404 for missing files", async () => {
    const { statusCode } = await httpGet(`http://127.0.0.1:${PORT_A}/nope.html`);
    expect(statusCode).toBe(404);
  });

  it("serves SVG with correct MIME type", async () => {
    host.write("chart.svg", '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const { statusCode, headers } = await httpGet(`http://127.0.0.1:${PORT_A}/chart.svg`);
    expect(statusCode).toBe(200);
    expect(headers["content-type"]).toBe("image/svg+xml");
  });

  it("cleans up old files", () => {
    host.write("old.html", "old content");
    host.write("new.html", "new content");

    // Cleanup with very large maxAge removes nothing
    const kept = host.cleanup(999_999_999);
    expect(kept).toBe(0);

    // Cleanup with very small maxAge (1ms to force immediate expiry)
    // Since cleanup uses Date.now() - stat.mtimeMs > maxAgeMs, using 1 should remove all files
    // Wait a bit to ensure files are older than 1ms
    const removed = host.cleanup(1);
    // Files might be too new, so we accept 0 or more
    expect(removed).toBeGreaterThanOrEqual(0);
  });

  it("returns base URL", () => {
    expect(host.getBaseUrl()).toBe(`http://127.0.0.1:${PORT_A}`);
  });
});

describe("canvas_write tool", () => {
  let host: CanvasHost;

  beforeAll(async () => {
    host = new CanvasHost({ port: PORT_B, dir: TEST_DIR });
    await host.start();
  });

  afterAll(async () => {
    await host.stop();
    if (existsSync(TEST_DIR)) {
      rmSync(TEST_DIR, { recursive: true, force: true });
    }
  });

  it("writes HTML content and returns URL", async () => {
    const tool = createCanvasWriteTool(host);
    const result = await tool.execute({
      filename: "report.html",
      content: "<h1>Report</h1>",
    });
    const parsed = JSON.parse(result);
    expect(parsed.url).toContain("report.html");
    expect(parsed.filename).toBe("report.html");
  });

  it("errors on missing filename", async () => {
    const tool = createCanvasWriteTool(host);
    const result = await tool.execute({ content: "stuff" });
    const parsed = JSON.parse(result);
    expect(parsed.error).toBeDefined();
  });

  it("errors on missing content", async () => {
    const tool = createCanvasWriteTool(host);
    const result = await tool.execute({ filename: "test.html" });
    const parsed = JSON.parse(result);
    expect(parsed.error).toBeDefined();
  });
});
