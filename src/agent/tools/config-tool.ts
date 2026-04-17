/** config tool — read and update OpenHermes runtime configuration.
 *
 * Adapted from OpenClaw's gateway tool for OpenHermes's simpler config system.
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import type { ToolHandler } from "../tool-registry.js";
import { readStringParam } from "./common.js";

export function createConfigTool(configPath?: string): ToolHandler {
  return {
    definition: {
      name: "config",
      description:
        "查看和修改 OpenHermes 运行时配置。支持读取配置、更新配置片段。" +
        "配置包括网关、模型、Agent、会话、定时任务等。" +
        "注意：修改配置后需要重启服务才能生效。",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["get", "patch"],
            description: "操作：get=读取配置，patch=合并更新配置",
          },
          path: {
            type: "string",
            description: "配置路径（点分隔），如 'gateway.port'、'agent.model'。留空返回全部配置。",
          },
          value: {
            type: "string",
            description: "要设置的 JSON 值（patch 操作需要）",
          },
        },
        required: ["action"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const action = readStringParam(args, "action");

      // Try to locate config file
      const candidates = [
        configPath,
        resolve(process.cwd(), "openhermes.config.json"),
        resolve(process.cwd(), "config.json"),
      ].filter(Boolean) as string[];

      let foundPath: string | null = null;
      for (const p of candidates) {
        if (existsSync(p)) {
          foundPath = p;
          break;
        }
      }

      if (!foundPath) {
        return JSON.stringify({
          error: "Config file not found",
          searched: candidates,
        });
      }

      try {
        const raw = readFileSync(foundPath, "utf-8");
        const config = JSON.parse(raw);

        if (action === "get") {
          const path = readStringParam(args, "path");
          if (!path) {
            return JSON.stringify({ config, path: foundPath });
          }
          const value = getValueAtPath(config, path);
          return JSON.stringify({ path, value, configFile: foundPath });
        }

        if (action === "patch") {
          const path = readStringParam(args, "path");
          const valueStr = readStringParam(args, "value");
          if (!path) return JSON.stringify({ error: "Missing 'path' for patch" });
          if (!valueStr) return JSON.stringify({ error: "Missing 'value' for patch" });

          let value: unknown;
          try {
            value = JSON.parse(valueStr);
          } catch {
            // Treat as plain string
            value = valueStr;
          }

          const newConfig = setValueAtPath(config, path, value);
          writeFileSync(foundPath, JSON.stringify(newConfig, null, 2) + "\n", "utf-8");

          return JSON.stringify({
            status: "patched",
            path,
            value,
            configFile: foundPath,
            note: "Restart the service to apply changes",
          });
        }

        return JSON.stringify({ error: `Unknown action: ${action}` });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}

function getValueAtPath(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = obj;
  for (const part of parts) {
    if (current && typeof current === "object") {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

function setValueAtPath(obj: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  const result = JSON.parse(JSON.stringify(obj));
  const parts = path.split(".");
  let current: Record<string, unknown> = result;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i]!;
    if (!current[part] || typeof current[part] !== "object") {
      current[part] = {};
    }
    current = current[part] as Record<string, unknown>;
  }
  current[parts[parts.length - 1]!] = value;
  return result;
}
