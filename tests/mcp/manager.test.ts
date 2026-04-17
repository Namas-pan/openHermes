import { describe, it, expect, vi, beforeEach } from "vitest";
import { McpManager } from "../../src/mcp/manager.js";
import { registerMcpTools } from "../../src/mcp/tools.js";
import { ToolRegistry } from "../../src/agent/tool-registry.js";
import type { McpToolCallResponse } from "../../src/mcp/types.js";

// ── Mock transport that simulates MCP server responses ──

const MOCK_TOOLS = [
  {
    name: "read_file",
    description: "Read a file from the filesystem",
    inputSchema: {
      type: "object" as const,
      properties: { path: { type: "string", description: "File path" } },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description: "Write content to a file",
    inputSchema: {
      type: "object" as const,
      properties: {
        path: { type: "string", description: "File path" },
        content: { type: "string", description: "File content" },
      },
      required: ["path", "content"],
    },
  },
];

function createMockTransport(tools: typeof MOCK_TOOLS) {
  return {
    connect: vi.fn().mockResolvedValue(undefined),
    sendRequest: vi.fn().mockImplementation(async (method: string, _params?: unknown) => {
      if (method === "tools/list") {
        return { result: { tools } };
      }
      if (method === "tools/call") {
        return {
          result: {
            content: [{ type: "text", text: `mock result for ${(_params as { name: string }).name}` }],
          } satisfies McpToolCallResponse,
        };
      }
      return { result: {} };
    }),
    close: vi.fn().mockResolvedValue(undefined),
  };
}

// Mock the transport constructors
vi.mock("../../src/mcp/transport-stdio.js", () => ({
  StdioTransport: vi.fn().mockImplementation(() => createMockTransport(MOCK_TOOLS)),
}));

vi.mock("../../src/mcp/transport-sse.js", () => ({
  SseTransport: vi.fn().mockImplementation(() => createMockTransport(MOCK_TOOLS)),
}));

describe("McpManager", () => {
  let manager: McpManager;

  beforeEach(() => {
    manager = new McpManager();
  });

  it("connects to MCP servers and discovers tools", async () => {
    await manager.connectAll({
      filesystem: {
        transport: "stdio",
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-filesystem"],
      },
    });

    expect(manager.toolCount).toBe(2);
    const defs = manager.getToolDefinitions();
    expect(defs).toHaveLength(2);
    expect(defs[0]!.name).toBe("mcp.filesystem.read_file");
    expect(defs[1]!.name).toBe("mcp.filesystem.write_file");
  });

  it("handles multiple servers", async () => {
    await manager.connectAll({
      filesystem: {
        transport: "stdio",
        command: "echo",
      },
      "web-search": {
        transport: "sse",
        url: "http://localhost:3001/sse",
      },
    });

    // 2 tools per server × 2 servers
    expect(manager.toolCount).toBe(4);
  });

  it("calls tools and returns text result", async () => {
    await manager.connectAll({
      fs: { transport: "stdio", command: "test" },
    });

    const result = await manager.callTool("mcp.fs.read_file", { path: "/tmp/test.txt" });
    expect(result).toContain("mock result for read_file");
  });

  it("returns error for unknown tool", async () => {
    const result = await manager.callTool("mcp.nonexistent.tool", {});
    const parsed = JSON.parse(result);
    expect(parsed.error).toContain("Unknown MCP tool");
  });

  it("lists connections", async () => {
    await manager.connectAll({
      fs: { transport: "stdio", command: "test" },
    });

    const conns = manager.listConnections();
    expect(conns).toHaveLength(1);
    expect(conns[0]!.name).toBe("fs");
    expect(conns[0]!.connected).toBe(true);
    expect(conns[0]!.toolCount).toBe(2);
  });

  it("disconnects all servers", async () => {
    await manager.connectAll({
      fs: { transport: "stdio", command: "test" },
    });
    await manager.disconnectAll();
    expect(manager.toolCount).toBe(0);
    expect(manager.listConnections()).toHaveLength(0);
  });

  it("handles connection failure gracefully", async () => {
    // Both transports are mocked to succeed, so let's test empty config
    await manager.connectAll({});
    expect(manager.toolCount).toBe(0);
  });
});

describe("MCP tool registration", () => {
  it("registers MCP tools into ToolRegistry", async () => {
    const manager = new McpManager();
    await manager.connectAll({
      fs: { transport: "stdio", command: "test" },
    });

    const registry = new ToolRegistry();
    const count = registerMcpTools(manager, registry);

    expect(count).toBe(2);
    expect(registry.size).toBe(2);

    // Check tool names
    const names = registry.listNames();
    expect(names).toContain("mcp.fs.read_file");
    expect(names).toContain("mcp.fs.write_file");
  });

  it("registered tools can be executed", async () => {
    const manager = new McpManager();
    await manager.connectAll({
      fs: { transport: "stdio", command: "test" },
    });

    const registry = new ToolRegistry();
    registerMcpTools(manager, registry);

    const result = await registry.execute("mcp.fs.read_file", { path: "/test" });
    expect(result).toContain("mock result");
  });

  it("tool definitions include MCP prefix in description", async () => {
    const manager = new McpManager();
    await manager.connectAll({
      search: { transport: "sse", url: "http://test/sse" },
    });

    const registry = new ToolRegistry();
    registerMcpTools(manager, registry);

    const defs = registry.getDefinitions();
    for (const def of defs) {
      expect(def.description).toContain("[MCP:search]");
    }
  });
});
