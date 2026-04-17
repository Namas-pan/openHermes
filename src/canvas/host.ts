/** Canvas host — serves agent-generated HTML content via HTTP.
 *
 * Provides a simple HTTP server that serves files from a content directory.
 * Agents can write HTML/images, and the frontend can display them via iframe.
 */

import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { resolve, join, extname } from "node:path";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html",
  ".htm": "text/html",
  ".css": "text/css",
  ".js": "application/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
};

export interface CanvasConfig {
  port?: number;
  dir?: string;
}

export class CanvasHost {
  private dir: string;
  private port: number;
  private baseUrl: string;
  private server: ReturnType<typeof import("http")["createServer"]> | null = null;

  constructor(config?: CanvasConfig) {
    this.port = config?.port ?? 8788;
    this.dir = resolve(config?.dir ?? "./canvas-content");
    this.baseUrl = `http://127.0.0.1:${this.port}`;
  }

  /** Start the HTTP server. */
  async start(): Promise<void> {
    if (!existsSync(this.dir)) {
      mkdirSync(this.dir, { recursive: true });
    }

    const http = await import("node:http");
    this.server = http.createServer((req, res) => {
      this.handleRequest(req, res);
    });

    return new Promise((resolve, reject) => {
      this.server!.listen(this.port, "127.0.0.1", () => {
        console.log(`[canvas] Serving on ${this.baseUrl}`);
        resolve();
      });
      this.server!.on("error", reject);
    });
  }

  /** Stop the HTTP server. */
  async stop(): Promise<void> {
    if (this.server) {
      return new Promise((resolve) => {
        this.server!.close(() => {
          this.server = null;
          resolve();
        });
      });
    }
  }

  /** Write content to a file and return the URL. */
  write(path: string, content: string | Buffer): string {
    const safeName = path.replace(/[^a-zA-Z0-9._-]/g, "_");
    const filePath = join(this.dir, safeName);
    const buffer = typeof content === "string" ? Buffer.from(content, "utf-8") : content;
    writeFileSync(filePath, buffer);
    return `${this.baseUrl}/${safeName}`;
  }

  /** Get the base URL. */
  getBaseUrl(): string {
    return this.baseUrl;
  }

  /** Clean up old files. */
  cleanup(maxAgeMs: number = 3600_000): number {
    if (!existsSync(this.dir)) return 0;
    const now = Date.now();
    let removed = 0;
    for (const file of readdirSync(this.dir)) {
      const filePath = join(this.dir, file);
      const stat = statSync(filePath);
      if (now - stat.mtimeMs > maxAgeMs) {
        unlinkSync(filePath);
        removed++;
      }
    }
    return removed;
  }

  private handleRequest(req: import("http").IncomingMessage, res: import("http").ServerResponse): void {
    const urlPath = (req.url ?? "/").split("?")[0]!;
    const safePath = urlPath.replace(/\.\./g, "").replace(/^\//, "");
    const filePath = join(this.dir, safePath || "index.html");

    if (!existsSync(filePath)) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }

    const ext = extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? "application/octet-stream";

    const content = readFileSync(filePath);
    res.writeHead(200, {
      "Content-Type": contentType,
      "Access-Control-Allow-Origin": "*",
      "Content-Length": content.length,
    });
    res.end(content);
  }
}
