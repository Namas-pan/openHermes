/** MCP SSE transport — connect to MCP server via HTTP SSE. */

export class SseTransport {
  private url: string;
  private headers: Record<string, string>;
  private messageEndpoint: string | null = null;

  constructor(config: { url: string; headers?: Record<string, string> }) {
    this.url = config.url;
    this.headers = config.headers ?? {};
  }

  async connect(): Promise<void> {
    // Connect to SSE endpoint and discover message endpoint
    const response = await fetch(this.url, {
      headers: {
        Accept: "text/event-stream",
        ...this.headers,
      },
    });

    if (!response.ok) {
      throw new Error(`MCP SSE connection failed: ${response.status}`);
    }

    // Parse SSE to find the message endpoint
    const text = await response.text();
    for (const line of text.split("\n")) {
      if (line.startsWith("data: ")) {
        try {
          const data = JSON.parse(line.slice(6)) as Record<string, unknown>;
          // Check for endpoint event
          if (data.endpoint) {
            this.messageEndpoint = data.endpoint as string;
          }
        } catch {
          // Skip non-JSON data
        }
      }
    }

    // Fallback: assume messages go to the same URL
    if (!this.messageEndpoint) {
      this.messageEndpoint = this.url.replace(/\/sse$/, "/messages");
    }
  }

  async sendRequest(method: string, params?: Record<string, unknown>): Promise<{ result?: unknown; error?: { message: string } }> {
    if (!this.messageEndpoint) throw new Error("Not connected");

    const response = await fetch(this.messageEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.headers,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method,
        ...(params !== undefined ? { params } : {}),
      }),
    });

    if (!response.ok) {
      throw new Error(`MCP SSE request failed: ${response.status}`);
    }

    return response.json() as Promise<{ result?: unknown; error?: { message: string } }>;
  }

  async close(): Promise<void> {
    this.messageEndpoint = null;
  }
}
