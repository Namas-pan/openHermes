/** sessions_spawn tool — create a new session and run an agent task. */

import type { ToolHandler } from "../tool-registry.js";
import { readStringParam } from "./common.js";

interface SpawnDeps {
  getStore: () => Promise<import("../../core/session/store.js").SessionStore>;
  createAgent: () => import("../engine.js").AgentEngine;
}

export function createSessionsSpawnTool(deps: SpawnDeps): ToolHandler {
  return {
    definition: {
      name: "sessions_spawn",
      description:
        "创建一个新会话并在其中执行任务。返回会话 ID 和 AI 的回复内容。" +
        "可用于并行处理子任务、在隔离环境中运行复杂操作。",
      parameters: {
        type: "object",
        properties: {
          task: {
            type: "string",
            description: "要在新会话中执行的任务描述",
          },
          label: {
            type: "string",
            description: "会话标签/标题（可选）",
          },
          model: {
            type: "string",
            description: "指定使用的模型（可选）",
          },
        },
        required: ["task"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const task = readStringParam(args, "task");
      if (!task) return JSON.stringify({ error: "Missing 'task'" });

      const label = readStringParam(args, "label") || "spawned session";
      const model = readStringParam(args, "model");

      try {
        const store = await deps.getStore();
        const sessionId = `spawn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

        // Create session
        store.createSession({
          id: sessionId,
          source: "spawn",
          title: label,
          model: model || undefined,
        });

        // Run agent
        const agent = deps.createAgent();
        const result = await agent.run(task);

        // Store messages
        store.appendMessage(sessionId, { role: "user", content: task });
        store.appendMessage(sessionId, { role: "assistant", content: result.content });

        return JSON.stringify({
          status: "completed",
          sessionId,
          label,
          turns: result.turns,
          content: result.content?.slice(0, 4000),
          usage: result.usage,
        });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
