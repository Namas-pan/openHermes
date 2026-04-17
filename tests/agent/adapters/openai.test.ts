import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { OpenAIAdapter } from "../../../src/agent/adapters/openai.js";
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

describe("OpenAIAdapter.supportsModel", () => {
  const a = new OpenAIAdapter("key");
  it("matches gpt- / o3 / o4 / chatgpt", () => {
    expect(a.supportsModel("gpt-4o")).toBe(true);
    expect(a.supportsModel("o3-mini")).toBe(true);
    expect(a.supportsModel("o4-xxx")).toBe(true);
    expect(a.supportsModel("chatgpt-extra")).toBe(true);
  });
  it("rejects claude", () => {
    expect(a.supportsModel("claude-sonnet-4-6")).toBe(false);
  });
});

describe("OpenAIAdapter.chat", () => {
  it("sends model/messages/max_tokens with Bearer header", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        id: "r1",
        model: "gpt-4o",
        choices: [{ message: { content: "hi" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 5, completion_tokens: 3 },
      }),
    );
    const a = new OpenAIAdapter("sk-test");
    const res = await a.chat({
      model: "gpt-4o",
      systemPrompt: "sys",
      messages: [{ role: "user", content: "hi" }],
      maxTokens: 100,
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect((init as RequestInit).headers).toMatchObject({
      Authorization: "Bearer sk-test",
      "Content-Type": "application/json",
    });
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.model).toBe("gpt-4o");
    expect(body.max_tokens).toBe(100);
    expect(body.messages[0]).toEqual({ role: "system", content: "sys" });
    expect(body.messages[1]).toEqual({ role: "user", content: "hi" });
    expect(res.content).toBe("hi");
    expect(res.usage.inputTokens).toBe(5);
    expect(res.usage.outputTokens).toBe(3);
  });

  it("maps toolCalls on assistant messages to function format", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        id: "r",
        model: "gpt-4o",
        choices: [{ message: { content: "" }, finish_reason: "stop" }],
        usage: {},
      }),
    );
    const a = new OpenAIAdapter("k");
    await a.chat({
      model: "gpt-4o",
      messages: [
        {
          role: "assistant",
          content: null,
          toolCalls: [{ id: "c1", name: "foo", arguments: '{"x":1}' }],
        },
      ],
    });
    const body = JSON.parse(
      (fetchMock.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body.messages[0].tool_calls).toEqual([
      {
        id: "c1",
        type: "function",
        function: { name: "foo", arguments: '{"x":1}' },
      },
    ]);
  });

  it("maps tools to function array", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        id: "r",
        model: "gpt-4o",
        choices: [{ message: { content: "ok" }, finish_reason: "stop" }],
        usage: {},
      }),
    );
    const a = new OpenAIAdapter("k");
    await a.chat({
      model: "gpt-4o",
      messages: [{ role: "user", content: "hi" }],
      tools: [{ name: "t", description: "d", parameters: { type: "object" } }],
    });
    const body = JSON.parse(
      (fetchMock.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body.tools).toEqual([
      {
        type: "function",
        function: { name: "t", description: "d", parameters: { type: "object" } },
      },
    ]);
  });

  it("parses tool_calls in response", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        id: "r",
        model: "gpt-4o",
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: "c1",
                  function: { name: "foo", arguments: '{"a":1}' },
                },
              ],
            },
            finish_reason: "tool_calls",
          },
        ],
        usage: { prompt_tokens: 1, completion_tokens: 2 },
      }),
    );
    const a = new OpenAIAdapter("k");
    const res = await a.chat({ model: "gpt-4o", messages: [] });
    expect(res.toolCalls).toEqual([
      { id: "c1", name: "foo", arguments: '{"a":1}' },
    ]);
    expect(res.finishReason).toBe("tool_calls");
  });

  it("maps prompt_tokens_details.cached_tokens to cacheReadTokens", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        id: "r",
        model: "gpt-4o",
        choices: [{ message: { content: "" }, finish_reason: "stop" }],
        usage: {
          prompt_tokens: 100,
          completion_tokens: 0,
          prompt_tokens_details: { cached_tokens: 42 },
        },
      }),
    );
    const a = new OpenAIAdapter("k");
    const res = await a.chat({ model: "gpt-4o", messages: [] });
    expect(res.usage.cacheReadTokens).toBe(42);
  });

  it("throws on non-2xx with body", async () => {
    fetchMock.mockResolvedValue(new Response("bad", { status: 429 }));
    const a = new OpenAIAdapter("k");
    await expect(a.chat({ model: "gpt-4o", messages: [] })).rejects.toThrow(
      /OpenAI API error 429: bad/,
    );
  });

  it("respects custom baseUrl with trailing slash trimmed", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        id: "r",
        model: "gpt-4o",
        choices: [{ message: { content: "" }, finish_reason: "stop" }],
        usage: {},
      }),
    );
    const a = new OpenAIAdapter("k", "https://proxy.example/v1/");
    await a.chat({ model: "gpt-4o", messages: [] });
    expect(fetchMock.mock.calls[0]![0]).toBe(
      "https://proxy.example/v1/chat/completions",
    );
  });
});

describe("OpenAIAdapter.chatStream", () => {
  it("accumulates content deltas and emits content chunks", async () => {
    fetchMock.mockResolvedValue(
      sseResponse([
        `data: ${JSON.stringify({
          id: "r",
          model: "gpt-4o",
          choices: [{ delta: { content: "Hel" } }],
        })}\n\n`,
        `data: ${JSON.stringify({
          id: "r",
          model: "gpt-4o",
          choices: [{ delta: { content: "lo" }, finish_reason: "stop" }],
        })}\n\n`,
        `data: [DONE]\n\n`,
      ]),
    );
    const a = new OpenAIAdapter("k");
    const chunks: StreamChunk[] = [];
    const res = await a.chatStream(
      { model: "gpt-4o", messages: [] },
      (c) => chunks.push(c),
    );
    expect(res.content).toBe("Hello");
    expect(res.finishReason).toBe("stop");
    expect(chunks.filter((c) => c.type === "content").map((c) => c.content))
      .toEqual(["Hel", "lo"]);
    expect(chunks.some((c) => c.type === "done")).toBe(true);
  });

  it("merges streamed tool_calls by index", async () => {
    fetchMock.mockResolvedValue(
      sseResponse([
        `data: ${JSON.stringify({
          id: "r",
          model: "gpt-4o",
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: "c1",
                    function: { name: "foo", arguments: '{"a":' },
                  },
                ],
              },
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          id: "r",
          model: "gpt-4o",
          choices: [
            {
              delta: {
                tool_calls: [{ index: 0, function: { arguments: "1}" } }],
              },
            },
          ],
        })}\n\n`,
        `data: [DONE]\n\n`,
      ]),
    );
    const a = new OpenAIAdapter("k");
    const res = await a.chatStream(
      { model: "gpt-4o", messages: [] },
      () => {},
    );
    expect(res.toolCalls).toEqual([
      { id: "c1", name: "foo", arguments: '{"a":1}' },
    ]);
  });
});
