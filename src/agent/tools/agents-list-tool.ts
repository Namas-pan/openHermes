/** agents_list tool — list available agent configurations.
 *
 * Adapted from OpenClaw's agents_list tool for OpenHermes.
 * Shows configured models and their providers.
 */

import type { ToolHandler } from "../tool-registry.js";
import type { ModelsConfig } from "../../config/types.js";

export function createAgentsListTool(getModelsConfig: () => ModelsConfig | null): ToolHandler {
  return {
    definition: {
      name: "agents_list",
      description:
        "列出可用的 AI 模型/代理配置。显示每个提供商下的模型列表。" +
        "用于了解当前系统配置了哪些模型可以使用。",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },

    async execute(): Promise<string> {
      const modelsConfig = getModelsConfig();

      if (!modelsConfig || !modelsConfig.providers) {
        return JSON.stringify({ error: "Models configuration not available" });
      }

      const agents: Array<{
        provider: string;
        modelId: string;
        name: string;
        api: string;
        contextWindow?: number;
      }> = [];

      for (const [providerName, provider] of Object.entries(modelsConfig.providers)) {
        const api = provider.api || "openai";
        if (provider.models.length === 0) {
          // Provider supports any model ID
          agents.push({
            provider: providerName,
            modelId: "*",
            name: `${providerName} (any model)`,
            api,
          });
        } else {
          for (const model of provider.models) {
            agents.push({
              provider: providerName,
              modelId: model.id,
              name: model.name || model.id,
              api: model.api || api,
              contextWindow: model.contextWindow,
            });
          }
        }
      }

      return JSON.stringify({
        count: agents.length,
        agents,
      });
    },
  };
}
