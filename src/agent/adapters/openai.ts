/** OpenAI API adapter — supports OpenAI and compatible endpoints. */

import type {
  ModelAdapter,
  ChatRequest,
  ChatResponse,
  StreamChunk,
  ToolCall,
} from "./base.js";

export class OpenAIAdapter implements ModelAdapter {
  readonly provider = "openai";
  private baseUrl: string;
  private apiKey: string;

  constructor(apiKey: string, baseUrl?: string) {
    this.apiKey = apiKey;
    this.baseUrl = (baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");
  }

  supportsModel(model: string): boolean {
    const lower = model.toLowerCase();
    return (
      lower.startsWith("gpt-") ||
      lower.startsWith("o3") ||
      lower.startsWith("o4") ||
      lower.includes("chatgpt")
    );
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const body = this.buildRequestBody(request);
    const url = `${this.baseUrl}/chat/completions`;

    console.log(`[openai] POST ${url} model=${body.model} messages=${(body.messages as unknown[]).length}`);

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      console.error(`[openai] error ${response.status}: ${errorBody.slice(0, 500)}`);
      throw new Error(
        `OpenAI API error ${response.status}: ${errorBody}`,
      );
    }

    const data = (await response.json()) as Record<string, unknown>;
    return this.parseResponse(data);
  }

  async chatStream(
    request: ChatRequest,
    onChunk: (chunk: StreamChunk) => void,
  ): Promise<ChatResponse> {
    const body = { ...this.buildRequestBody(request), stream: true };

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`OpenAI API error ${response.status}: ${errorBody}`);
    }

    return this.parseStreamResponse(response, onChunk);
  }

  private buildRequestBody(request: ChatRequest): Record<string, unknown> {
    const messages: Array<Record<string, unknown>> = [];

    if (request.systemPrompt) {
      messages.push({ role: "system", content: request.systemPrompt });
    }

    for (const msg of request.messages) {
      const m: Record<string, unknown> = { role: msg.role, content: msg.content };
      if (msg.toolCallId) m.tool_call_id = msg.toolCallId;
      if (msg.toolCalls) {
        m.tool_calls = msg.toolCalls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: { name: tc.name, arguments: tc.arguments },
        }));
      }
      messages.push(m);
    }

    const body: Record<string, unknown> = {
      model: request.model,
      messages,
      max_tokens: request.maxTokens ?? 4096,
    };

    if (request.temperature !== undefined) {
      body.temperature = request.temperature;
    }

    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
    }

    return body;
  }

  private parseResponse(data: Record<string, unknown>): ChatResponse {
    const choices = data.choices as Array<Record<string, unknown>>;
    const choice = choices?.[0];
    const message = choice?.message as Record<string, unknown> | undefined;
    const usage = data.usage as Record<string, number> | undefined;

    let toolCalls: ToolCall[] | undefined;
    if (message?.tool_calls) {
      toolCalls = (message.tool_calls as Array<Record<string, unknown>>).map(
        (tc) => {
          const fn = tc.function as Record<string, string>;
          return {
            id: tc.id as string,
            name: fn.name,
            arguments: fn.arguments,
          };
        },
      );
    }

    return {
      id: data.id as string,
      model: data.model as string,
      content: (message?.content as string) ?? null,
      toolCalls,
      usage: {
        inputTokens: usage?.prompt_tokens ?? 0,
        outputTokens: usage?.completion_tokens ?? 0,
        cacheReadTokens:
          ((usage?.prompt_tokens_details as unknown as Record<string, number>)?.cached_tokens) ?? 0,
        cacheWriteTokens: 0,
      },
      finishReason: (choice?.finish_reason as string) ?? "stop",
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
        if (data === "[DONE]") {
          onChunk({ type: "done" });
          break;
        }

        try {
          const chunk = JSON.parse(data) as Record<string, unknown>;
          id = (chunk.id as string) || id;
          model = (chunk.model as string) || model;

          const choices = chunk.choices as Array<Record<string, unknown>>;
          const choice = choices?.[0];
          if (!choice) continue;

          finishReason = (choice.finish_reason as string) ?? finishReason;

          const delta = choice.delta as Record<string, unknown> | undefined;
          if (!delta) continue;

          if (delta.content) {
            content += delta.content;
            onChunk({ type: "content", content: delta.content as string });
          }

          if (delta.tool_calls) {
            for (const tc of delta.tool_calls as Array<Record<string, unknown>>) {
              const idx = (tc.index as number) ?? 0;
              const fn = tc.function as Record<string, string> | undefined;
              const existing = toolCalls.get(idx);

              if (existing) {
                if (fn?.arguments) existing.arguments += fn.arguments;
                if (fn?.name) existing.name = fn.name;
              } else {
                toolCalls.set(idx, {
                  id: (tc.id as string) ?? `tc_${idx}`,
                  name: fn?.name ?? "",
                  arguments: fn?.arguments ?? "",
                });
              }

              onChunk({
                type: "tool_call",
                toolCall: { index: idx, ...toolCalls.get(idx) },
              });
            }
          }

          // Usage from stream (if available)
          if (chunk.usage) {
            const u = chunk.usage as Record<string, number>;
            usage = {
              inputTokens: u.prompt_tokens ?? 0,
              outputTokens: u.completion_tokens ?? 0,
              cacheReadTokens: 0,
              cacheWriteTokens: 0,
            };
            onChunk({ type: "usage", usage });
          }
        } catch {
          // Skip malformed chunks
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
