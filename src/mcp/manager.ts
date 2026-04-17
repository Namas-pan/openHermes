/** MCP Manager — lifecycle management for multiple MCP server connections.
 *
 * Connects to configured MCP servers, discovers tools,
 * and routes tool calls to the appropriate server.
 */

import { StdioTransport } from "./transport-stdio.js";
import { SseTransport } from "./transport-sse.js";
import type {
  McpServerConfig,
  McpToolInfo,
  McpListToolsResult,
  McpToolCallParams,
  McpToolCallResponse,
} from "./types.js";
import type { ToolDefinition } from "../agent/adapters/base.js";

interface McpConnection {
  name: string;
  config: McpServerConfig;
  transport: StdioTransport | SseTransport;
  tools: McpToolInfo[];
  connected: boolean;
}

export class McpManager {
  private connections: Map<string, McpConnection> = new Map();
  private allTools: Map<string, McpToolInfo> = new Map();

  /** Connect to all configured MCP servers and discover tools. */
  async connectAll(servers: Record<string, McpServerConfig>): Promise<void> {
    const entries = Object.entries(servers);
    if (entries.length === 0) return;

    console.log(`[mcp] Connecting to ${entries.length} server(s)...`);

    const results = await Promise.allSettled(
      entries.map(([name, config]) => this.connectOne(name, config)),
    );

    let connected = 0;
    let failed = 0;
    for (const result of results) {
      if (result.status === "fulfilled") connected++;
      else failed++;
    }

    console.log(`[mcp] Connected: ${connected}, Failed: ${failed}, Tools: ${this.allTools.size}`);
  }

  private async connectOne(name: string, config: McpServerConfig): Promise<void> {
    let transport: StdioTransport | SseTransport;

    if (config.transport === "stdio") {
      if (!config.command) throw new Error(`MCP server "${name}": missing command for stdio transport`);
      transport = new StdioTransport();
      await transport.connect({
        command: config.command,
        args: config.args,
        env: config.env,
        cwd: config.cwd,
      });
    } else {
      if (!config.url) throw new Error(`MCP server "${name}": missing url for sse transport`);
      transport = new SseTransport({ url: config.url, headers: config.headers });
      await transport.connect();
    }

    const conn: McpConnection = {
      name,
      config,
      transport,
      tools: [],
      connected: true,
    };

    // Discover tools
    try {
      const response = await transport.sendRequest("tools/list", {});
      const result = response.result as McpListToolsResult | undefined;
      if (result?.tools) {
        for (const tool of result.tools) {
          const info: McpToolInfo = {
            serverName: name,
            toolName: tool.name,
            fullName: `mcp.${name}.${tool.name}`,
            description: tool.description ?? "",
            inputSchema: tool.inputSchema,
          };
          conn.tools.push(info);
          this.allTools.set(info.fullName, info);
        }
      }
    } catch (err) {
      console.warn(`[mcp] Failed to discover tools from "${name}": ${(err as Error).message}`);
    }

    this.connections.set(name, conn);
  }

  /** Get all discovered tool definitions (for registering with ToolRegistry). */
  getToolDefinitions(): ToolDefinition[] {
    return Array.from(this.allTools.values()).map((info) => ({
      name: info.fullName,
      description: `[MCP:${info.serverName}] ${info.description}`,
      parameters: info.inputSchema as ToolDefinition["parameters"],
    }));
  }

  /** Call an MCP tool by its full name. */
  async callTool(fullName: string, args: Record<string, unknown>): Promise<string> {
    const info = this.allTools.get(fullName);
    if (!info) {
      return JSON.stringify({ error: `Unknown MCP tool: ${fullName}` });
    }

    const conn = this.connections.get(info.serverName);
    if (!conn || !conn.connected) {
      return JSON.stringify({ error: `MCP server "${info.serverName}" not connected` });
    }

    try {
      const response = await conn.transport.sendRequest("tools/call", {
        name: info.toolName,
        arguments: args,
      } satisfies McpToolCallParams);

      const result = response.result as McpToolCallResponse | undefined;
      if (!result) {
        return JSON.stringify({ error: "Empty response from MCP server" });
      }

      // Extract text from content array
      const textParts: string[] = [];
      for (const item of result.content ?? []) {
        if (item.type === "text" && item.text) {
          textParts.push(item.text);
        }
      }

      const content = textParts.join("\n");
      if (result.isError) {
        return JSON.stringify({ error: content });
      }
      return content;
    } catch (err) {
      return JSON.stringify({ error: `MCP call failed: ${(err as Error).message}` });
    }
  }

  /** Get info about a specific tool. */
  getToolInfo(fullName: string): McpToolInfo | undefined {
    return this.allTools.get(fullName);
  }

  /** List all connected servers and their tools. */
  listConnections(): Array<{ name: string; connected: boolean; toolCount: number }> {
    return Array.from(this.connections.values()).map((conn) => ({
      name: conn.name,
      connected: conn.connected,
      toolCount: conn.tools.length,
    }));
  }

  /** Total number of discovered tools. */
  get toolCount(): number {
    return this.allTools.size;
  }

  /** Disconnect from all MCP servers. */
  async disconnectAll(): Promise<void> {
    const promises = Array.from(this.connections.values()).map((conn) =>
      conn.transport.close().catch((err) => {
        console.warn(`[mcp] Error closing "${conn.name}": ${err}`);
      }),
    );
    await Promise.all(promises);
    this.connections.clear();
    this.allTools.clear();
    console.log("[mcp] All connections closed");
  }
}
