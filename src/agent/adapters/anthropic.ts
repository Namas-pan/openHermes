/** Anthropic API adapter — supports Claude models. */

import type {
  ModelAdapter,
  ChatRequest,
  ChatResponse,
  StreamChunk,
  ToolCall,
} from "./base.js";

export class AnthropicAdapter implements ModelAdapter {
  readonly provider = "anthropic";
  private baseUrl: string;
  private apiKey: string;

  constructor(apiKey: string, baseUrl?: string) {
    this.apiKey = apiKey;
    this.baseUrl = (baseUrl ?? "https://api.anthropic.com").replace(/\/$/, "");
  }

  supportsModel(model: string): boolean {
    return model.toLowerCase().includes("claude");
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const body = this.buildRequestBody(request);

    const response = await fetch(`${this.baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`Anthropic API error ${response.status}: ${errorBody}`);
    }

    const data = (await response.json()) as Record<string, unknown>;
    return this.parseResponse(data);
  }

  async chatStream(
    request: ChatRequest,
    onChunk: (chunk: StreamChunk) => void,
  ): Promise<ChatResponse> {
    const body = { ...this.buildRequestBody(request), stream: true };

    const response = await fetch(`${this.baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`Anthropic API error ${response.status}: ${errorBody}`);
    }

    return this.parseStreamResponse(response, onChunk);
  }

  private buildRequestBody(request: ChatRequest): Record<string, unknown> {
    const messages: Array<Record<string, unknown>> = [];

    for (const msg of request.messages) {
      if (msg.role === "system") continue; // System goes separately

      if (msg.role === "tool") {
        messages.push({
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: msg.toolCallId,
              content: msg.content,
            },
          ],
        });
      } else if (msg.toolCalls) {
        messages.push({
          role: "assistant",
          content: [
            ...(msg.content ? [{ type: "text", text: msg.content }] : []),
            ...msg.toolCalls.map((tc) => ({
              type: "tool_use",
              id: tc.id,
              name: tc.name,
              input: JSON.parse(tc.arguments || "{}"),
            })),
          ],
        });
      } else {
        messages.push({ role: msg.role, content: msg.content });
      }
    }

    const body: Record<string, unknown> = {
      model: request.model,
      messages,
      max_tokens: request.maxTokens ?? 4096,
    };

    if (request.systemPrompt) {
      body.system = request.systemPrompt;
    }

    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      }));
    }

    return body;
  }

  private parseResponse(data: Record<string, unknown>): ChatResponse {
    const contentBlocks = data.content as Array<Record<string, unknown>>;
    let text = "";
    const toolCalls: ToolCall[] = [];

    for (const block of contentBlocks ?? []) {
      if (block.type === "text") {
        text += block.text as string;
      } else if (block.type === "tool_use") {
        toolCalls.push({
          id: block.id as string,
          name: block.name as string,
          arguments: JSON.stringify(block.input),
        });
      }
    }

    const usage = data.usage as Record<string, number> | undefined;

    return {
      id: data.id as string,
      model: data.model as string,
      content: text || null,
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      usage: {
        inputTokens: usage?.input_tokens ?? 0,
        outputTokens: usage?.output_tokens ?? 0,
        cacheReadTokens: usage?.cache_read_input_tokens ?? 0,
        cacheWriteTokens: usage?.cache_creation_input_tokens ?? 0,
      },
      finishReason: (data.stop_reason as string) ?? "stop",
    };
  }

  private async parseStreamResponse(
    response: Response,
    onChunk: (chunk: StreamChunk) => void,
  ): Promise<ChatResponse> {
    const reader = response.body?.getReader();
    if (!reader) throw new Error("No response body");

    const decoder = new TextDecoder();
    let content = "";
    let model = "";
    let id = "";
    let finishReason = "stop";
    const toolCalls: Map<number, ToolCall> = new Map();
    let usage: ChatResponse["usage"] = {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    };

    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data: ")) continue;
        const data = trimmed.slice(6);

        try {
          const event = JSON.parse(data) as Record<string, unknown>;
          const type = event.type as string;

          if (type === "message_start") {
            const msg = event.message as Record<string, unknown>;
            id = (msg.id as string) || id;
            model = (msg.model as string) || model;
          } else if (type === "content_block_delta") {
            const delta = event.delta as Record<string, unknown>;
            if (delta.type === "text_delta") {
              const text = delta.text as string;
              content += text;
              onChunk({ type: "content", content: text });
            } else if (delta.type === "input_json_delta") {
              const idx = (event.index as number) ?? 0;
              const existing = toolCalls.get(idx);
              if (existing) {
                existing.arguments += (delta.partial_json as string) ?? "";
              }
            }
          } else if (type === "content_block_start") {
            const block = event.content_block as Record<string, unknown>;
            const idx = (event.index as number) ?? 0;
            if (block.type === "tool_use") {
              toolCalls.set(idx, {
                id: (block.id as string) ?? `tc_${idx}`,
                name: (block.name as string) ?? "",
                arguments: "",
              });
            }
          } else if (type === "message_delta") {
            const delta = event.delta as Record<string, unknown>;
            finishReason = (delta.stop_reason as string) ?? finishReason;

            const u = event.usage as Record<string, number> | undefined;
            if (u) {
              usage.outputTokens = u.output_tokens ?? 0;
              onChunk({ type: "usage", usage });
            }
          } else if (type === "message_stop") {
            onChunk({ type: "done" });
          }
        } catch {
          // Skip malformed events
        }
      }
    }

    return {
      id,
      model,
      content: content || null,
      toolCalls: toolCalls.size > 0 ? Array.from(toolCalls.values()) : undefined,
      usage,
      finishReason,
    };
  }
}
