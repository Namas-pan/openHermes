/** MCP (Model Context Protocol) types. */

/** MCP server configuration. */
export interface McpServerConfig {
  /** Transport type */
  transport: "stdio" | "sse";
  /** stdio: command to launch */
  command?: string;
  /** stdio: command arguments */
  args?: string[];
  /** stdio: environment variables */
  env?: Record<string, string>;
  /** stdio: working directory */
  cwd?: string;
  /** sse: server URL */
  url?: string;
  /** sse: extra headers */
  headers?: Record<string, string>;
}

/** MCP tool metadata discovered from a server. */
export interface McpToolInfo {
  /** Server name this tool belongs to */
  serverName: string;
  /** Original tool name from the MCP server */
  toolName: string;
  /** Full qualified name: "mcp.{serverName}.{toolName}" */
  fullName: string;
  /** Tool description */
  description: string;
  /** JSON Schema for tool input */
  inputSchema: Record<string, unknown>;
}

/** Result of calling an MCP tool. */
export interface McpToolCallResult {
  /** Whether the call succeeded */
  isError: boolean;
  /** Text content of the result */
  content: string;
}

/** JSON-RPC request (for stdio transport). */
export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

/** JSON-RPC response. */
export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

/** MCP tools/list result shape. */
export interface McpListToolsResult {
  tools: Array<{
    name: string;
    description?: string;
    inputSchema: Record<string, unknown>;
  }>;
}

/** MCP tools/call params shape. */
export interface McpToolCallParams {
  name: string;
  arguments: Record<string, unknown>;
}

/** MCP tools/call result shape. */
export interface McpToolCallResponse {
  content: Array<{
    type: string;
    text?: string;
    [key: string]: unknown;
  }>;
  isError?: boolean;
}

/** MCP config section in app config. */
export interface McpConfig {
  servers: Record<string, McpServerConfig>;
}
