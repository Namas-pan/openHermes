/** MCP tool adapter — bridges MCP tools to the ToolHandler interface. */

import type { ToolHandler } from "../agent/tool-registry.js";
import type { McpManager } from "./manager.js";
import type { McpToolInfo } from "./types.js";

/** Create a ToolHandler for an MCP tool. */
export function createMcpToolHandler(
  toolInfo: McpToolInfo,
  manager: McpManager,
): ToolHandler {
  return {
    definition: {
      name: toolInfo.fullName,
      description: `[MCP:${toolInfo.serverName}] ${toolInfo.description}`,
      parameters: toolInfo.inputSchema as {
        type: "object";
        properties: Record<string, unknown>;
        required?: string[];
      },
    },
    async execute(args: Record<string, unknown>): Promise<string> {
      return manager.callTool(toolInfo.fullName, args);
    },
  };
}

/** Register all discovered MCP tools into a ToolRegistry. */
export function registerMcpTools(manager: McpManager, registry: { register: (handler: ToolHandler) => void }): number {
  const definitions = manager.getToolDefinitions();
  for (const def of definitions) {
    const info = manager.getToolInfo(def.name);
    if (info) {
      registry.register(createMcpToolHandler(info, manager));
    }
  }
  return definitions.length;
}
