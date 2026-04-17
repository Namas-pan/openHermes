/** Model adapter interface — abstracts LLM provider APIs. */

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  toolCallId?: string;
  toolCalls?: ToolCall[];
  toolName?: string;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  systemPrompt?: string;
  tools?: ToolDefinition[];
  maxTokens?: number;
  temperature?: number;
  stream?: boolean;
}

export interface ChatResponse {
  id: string;
  model: string;
  content: string | null;
  toolCalls?: ToolCall[];
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  };
  finishReason: "stop" | "tool_use" | "max_tokens" | "end_turn" | string;
}

export interface StreamChunk {
  type: "content" | "tool_call" | "usage" | "done";
  content?: string;
  toolCall?: Partial<ToolCall> & { index?: number };
  usage?: ChatResponse["usage"];
}

export interface ModelAdapter {
  /** Provider name */
  readonly provider: string;

  /** Send a chat completion request */
  chat(request: ChatRequest): Promise<ChatResponse>;

  /** Send a streaming chat completion request */
  chatStream(
    request: ChatRequest,
    onChunk: (chunk: StreamChunk) => void,
  ): Promise<ChatResponse>;

  /** Check if a model is supported by this adapter */
  supportsModel(model: string): boolean;
}
