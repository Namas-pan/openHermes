import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { AnthropicAdapter } from "../../../src/agent/adapters/anthropic.js";
import type { StreamChunk } from "../../../src/agent/adapters/base.js";

const fetchMock = vi.fn();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function sseResponse(events: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const e of events) controller.enqueue(encoder.encode(e));
      controller.close();
    },
  });
  return new Response(stream, { status: 200 });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("AnthropicAdapter.supportsModel", () => {
  const a = new AnthropicAdapter("key");
  it("matches claude", () => {
    expect(a.supportsModel("claude-sonnet-4-6")).toBe(true);
    expect(a.supportsModel("Claude-Opus")).toBe(true);
  });
  it("rejects gpt", () => {
    expect(a.supportsModel("gpt-4o")).toBe(false);
  });
});

describe("AnthropicAdapter.chat", () => {
  it("uses x-api-key + anthropic-version headers", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        id: "r",
        model: "claude",
        content: [{ type: "text", text: "hi" }],
        usage: { input_tokens: 1, output_tokens: 1 },
        stop_reason: "end_turn",
      }),
    );
    const a = new AnthropicAdapter("sk-ant-test");
    await a.chat({ model: "claude", messages: [{ role: "user", content: "hi" }] });
    const headers = (fetchMock.mock.calls[0]![1] as RequestInit).headers as Record<
      string,
      string
    >;
    expect(headers["x-api-key"]).toBe("sk-ant-test");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
  });

  it("puts systemPrompt in top-level system field", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        id: "r",
        model: "claude",
        content: [{ type: "text", text: "ok" }],
        usage: {},
        stop_reason: "end_turn",
      }),
    );
    const a = new AnthropicAdapter("k");
    await a.chat({
      model: "claude",
      systemPrompt: "sys",
      messages: [{ role: "user", content: "hi" }],
    });
    const body = JSON.parse(
      (fetchMock.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body.system).toBe("sys");
    expect(body.messages[0]).toEqual({ role: "user", content: "hi" });
  });

  it("maps tools to input_schema", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        id: "r",
        model: "claude",
        content: [],
        usage: {},
        stop_reason: "end_turn",
      }),
    );
    const a = new AnthropicAdapter("k");
    await a.chat({
      model: "claude",
      messages: [{ role: "user", content: "hi" }],
      tools: [{ name: "t", description: "d", parameters: { type: "object" } }],
    });
    const body = JSON.parse(
      (fetchMock.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body.tools).toEqual([
      { name: "t", description: "d", input_schema: { type: "object" } },
    ]);
  });

  it("converts tool messages to user role with tool_result block", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        id: "r",
        model: "claude",
        content: [],
        usage: {},
        stop_reason: "end_turn",
      }),
    );
    const a = new AnthropicAdapter("k");
    await a.chat({
      model: "claude",
      messages: [
        { role: "tool", content: "result", toolCallId: "c1", toolName: "t" },
      ],
    });
    const body = JSON.parse(
      (fetchMock.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body.messages[0]).toEqual({
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "c1", content: "result" },
      ],
    });
  });

  it("converts assistant toolCalls to tool_use blocks", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        id: "r",
        model: "claude",
        content: [],
        usage: {},
        stop_reason: "end_turn",
      }),
    );
    const a = new AnthropicAdapter("k");
    await a.chat({
      model: "claude",
      messages: [
        {
          role: "assistant",
          content: "preamble",
          toolCalls: [{ id: "c1", name: "foo", arguments: '{"a":1}' }],
        },
      ],
    });
    const body = JSON.parse(
      (fetchMock.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body.messages[0]).toEqual({
      role: "assistant",
      content: [
        { type: "text", text: "preamble" },
        { type: "tool_use", id: "c1", name: "foo", input: { a: 1 } },
      ],
    });
  });

  it("parses text + tool_use blocks and cache tokens", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        id: "r",
        model: "claude",
        content: [
          { type: "text", text: "hello " },
          { type: "text", text: "world" },
          { type: "tool_use", id: "c1", name: "foo", input: { a: 1 } },
        ],
        usage: {
          input_tokens: 10,
          output_tokens: 5,
          cache_read_input_tokens: 3,
          cache_creation_input_tokens: 2,
        },
        stop_reason: "tool_use",
      }),
    );
    const a = new AnthropicAdapter("k");
    const res = await a.chat({ model: "claude", messages: [] });
    expect(res.content).toBe("hello world");
    expect(res.toolCalls).toEqual([
      { id: "c1", name: "foo", arguments: '{"a":1}' },
    ]);
    expect(res.usage).toEqual({
      inputTokens: 10,
      outputTokens: 5,
      cacheReadTokens: 3,
      cacheWriteTokens: 2,
    });
    expect(res.finishReason).toBe("tool_use");
  });

  it("throws on non-2xx", async () => {
    fetchMock.mockResolvedValue(new Response("bad", { status: 500 }));
    const a = new AnthropicAdapter("k");
    await expect(
      a.chat({ model: "claude", messages: [] }),
    ).rejects.toThrow(/Anthropic API error 500: bad/);
  });
});

describe("AnthropicAdapter.chatStream", () => {
  it("parses text_delta into content chunks", async () => {
    fetchMock.mockResolvedValue(
      sseResponse([
        `data: ${JSON.stringify({
          type: "message_start",
          message: { id: "r", model: "claude" },
        })}\n\n`,
        `data: ${JSON.stringify({
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "Hel" },
        })}\n\n`,
        `data: ${JSON.stringify({
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "lo" },
        })}\n\n`,
        `data: ${JSON.stringify({
          type: "message_delta",
          delta: { stop_reason: "end_turn" },
          usage: { output_tokens: 2 },
        })}\n\n`,
        `data: ${JSON.stringify({ type: "message_stop" })}\n\n`,
      ]),
    );
    const a = new AnthropicAdapter("k");
    const chunks: StreamChunk[] = [];
    const res = await a.chatStream(
      { model: "claude", messages: [] },
      (c) => chunks.push(c),
    );
    expect(res.content).toBe("Hello");
    expect(res.finishReason).toBe("end_turn");
    expect(res.id).toBe("r");
    expect(chunks.some((c) => c.type === "done")).toBe(true);
    expect(chunks.filter((c) => c.type === "content").map((c) => c.content))
      .toEqual(["Hel", "lo"]);
  });

  it("merges tool_use block + input_json_delta", async () => {
    fetchMock.mockResolvedValue(
      sseResponse([
        `data: ${JSON.stringify({
          type: "content_block_start",
          index: 0,
          content_block: { type: "tool_use", id: "c1", name: "foo" },
        })}\n\n`,
        `data: ${JSON.stringify({
          type: "content_block_delta",
          index: 0,
          delta: { type: "input_json_delta", partial_json: '{"a":' },
        })}\n\n`,
        `data: ${JSON.stringify({
          type: "content_block_delta",
          index: 0,
          delta: { type: "input_json_delta", partial_json: "1}" },
        })}\n\n`,
        `data: ${JSON.stringify({ type: "message_stop" })}\n\n`,
      ]),
    );
    const a = new AnthropicAdapter("k");
    const res = await a.chatStream(
      { model: "claude", messages: [] },
      () => {},
    );
    expect(res.toolCalls).toEqual([
      { id: "c1", name: "foo", arguments: '{"a":1}' },
    ]);
  });
});
