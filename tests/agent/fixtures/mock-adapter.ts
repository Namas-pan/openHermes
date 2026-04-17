/** MockAdapter for AgentEngine tests — queue-driven responses. */
import type {
  ModelAdapter,
  ChatRequest,
  ChatResponse,
  StreamChunk,
  ToolCall,
} from "../../../src/agent/adapters/base.js";

export interface MockResponse {
  content?: string | null;
  toolCalls?: ToolCall[];
  finishReason?: string;
  inputTokens?: number;
  outputTokens?: number;
  throwError?: Error;
}

export class MockAdapter implements ModelAdapter {
  readonly provider = "mock";
  private responses: MockResponse[] = [];
  readonly requests: ChatRequest[] = [];

  queue(responses: MockResponse[]): void {
    this.responses.push(...responses);
  }

  supportsModel(): boolean {
    return true;
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    this.requests.push(request);
    const r = this.responses.shift();
    if (!r) throw new Error("MockAdapter: response queue empty");
    if (r.throwError) throw r.throwError;
    return this.toResponse(r);
  }

  async chatStream(
    request: ChatRequest,
    onChunk: (chunk: StreamChunk) => void,
  ): Promise<ChatResponse> {
    this.requests.push(request);
    const r = this.responses.shift();
    if (!r) throw new Error("MockAdapter: response queue empty");
    if (r.throwError) throw r.throwError;
    if (r.content) {
      for (const ch of r.content) onChunk({ type: "content", content: ch });
    }
    return this.toResponse(r);
  }

  private toResponse(r: MockResponse): ChatResponse {
    return {
      id: "mock-id",
      model: "mock-model",
      content: r.content ?? null,
      toolCalls: r.toolCalls,
      usage: {
        inputTokens: r.inputTokens ?? 1,
        outputTokens: r.outputTokens ?? 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      finishReason: r.finishReason ?? (r.toolCalls ? "tool_use" : "stop"),
    };
  }
}
