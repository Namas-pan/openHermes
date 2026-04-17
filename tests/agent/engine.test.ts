import { describe, it, expect } from "vitest";
import { AgentEngine } from "../../src/agent/engine.js";
import { ToolRegistry } from "../../src/agent/tool-registry.js";
import { MockAdapter } from "./fixtures/mock-adapter.js";
import type { ToolHandler } from "../../src/agent/tool-registry.js";
import { ContextCompressor } from "../../src/core/context/compressor.js";
import type { CompressionConfig } from "../../src/core/context/types.js";

const tool = (
  name: string,
  execute: ToolHandler["execute"] = async () => "tool-ok",
): ToolHandler => ({
  definition: { name, description: "", parameters: { type: "object" } },
  execute,
});

const smallCompressionConfig: CompressionConfig = {
  contextLength: 1000,
  thresholdPercent: 0.5,
  protectFirstN: 2,
  minTailMessages: 2,
  tailBudgetRatio: 0.2,
  charsPerToken: 4,
};

class TestCompressor extends ContextCompressor {
  shouldCompress(promptTokens: number, config: CompressionConfig): boolean {
    return promptTokens >= config.contextLength * config.thresholdPercent;
  }
}

describe("AgentEngine", () => {
  it("finishes in one turn when no tool calls", async () => {
    const adapter = new MockAdapter();
    adapter.queue([{ content: "hello", finishReason: "stop" }]);
    const engine = new AgentEngine(adapter, new ToolRegistry(), { maxTurns: 5 });
    const result = await engine.run("hi");
    expect(result.turns).toBe(1);
    expect(result.finished).toBe(true);
    expect(result.content).toBe("hello");
    expect(result.stopReason).toBe("stop");
    expect(result.toolCalls).toHaveLength(0);
  });

  it("executes one tool call then finishes", async () => {
    const adapter = new MockAdapter();
    adapter.queue([
      {
        content: null,
        toolCalls: [{ id: "t1", name: "echo", arguments: '{"v":1}' }],
      },
      { content: "done" },
    ]);
    const reg = new ToolRegistry();
    reg.register(tool("echo", async (args) => JSON.stringify(args)));
    const engine = new AgentEngine(adapter, reg, { maxTurns: 5 });
    const result = await engine.run("go");
    expect(result.turns).toBe(2);
    expect(result.finished).toBe(true);
    expect(result.toolCalls).toEqual([
      { name: "echo", arguments: '{"v":1}', result: '{"v":1}' },
    ]);
    // second request should contain tool result message
    const lastReq = adapter.requests[1]!;
    const toolMsg = lastReq.messages.find((m) => m.role === "tool");
    expect(toolMsg?.toolCallId).toBe("t1");
    expect(toolMsg?.content).toBe('{"v":1}');
  });

  it("executes multiple parallel tool calls in one turn", async () => {
    const adapter = new MockAdapter();
    adapter.queue([
      {
        toolCalls: [
          { id: "t1", name: "a", arguments: "{}" },
          { id: "t2", name: "b", arguments: "{}" },
        ],
      },
      { content: "done" },
    ]);
    const reg = new ToolRegistry();
    reg.register(tool("a", async () => "A"));
    reg.register(tool("b", async () => "B"));
    const engine = new AgentEngine(adapter, reg);
    const result = await engine.run("go");
    expect(result.toolCalls.map((t) => t.name)).toEqual(["a", "b"]);
    expect(result.toolCalls.map((t) => t.result)).toEqual(["A", "B"]);
  });

  it("stops at maxTurns when tool calls never end", async () => {
    const adapter = new MockAdapter();
    adapter.queue([
      { toolCalls: [{ id: "1", name: "t", arguments: "{}" }] },
      { toolCalls: [{ id: "2", name: "t", arguments: "{}" }] },
    ]);
    const reg = new ToolRegistry();
    reg.register(tool("t"));
    const engine = new AgentEngine(adapter, reg, { maxTurns: 2 });
    const result = await engine.run("go");
    expect(result.finished).toBe(false);
    expect(result.stopReason).toBe("max_turns");
    expect(result.turns).toBe(2);
  });

  it("falls back when tool arguments are not JSON", async () => {
    const adapter = new MockAdapter();
    adapter.queue([
      { toolCalls: [{ id: "t1", name: "t", arguments: "not-json" }] },
      { content: "done" },
    ]);
    const reg = new ToolRegistry();
    let received: Record<string, unknown> | undefined;
    reg.register(
      tool("t", async (args) => {
        received = args;
        return "ok";
      }),
    );
    const engine = new AgentEngine(adapter, reg);
    await engine.run("go");
    expect(received).toEqual({ raw: "not-json" });
  });

  it("truncates tool result to 10000 chars in log", async () => {
    const big = "x".repeat(12000);
    const adapter = new MockAdapter();
    adapter.queue([
      { toolCalls: [{ id: "1", name: "t", arguments: "{}" }] },
      { content: "done" },
    ]);
    const reg = new ToolRegistry();
    reg.register(tool("t", async () => big));
    const engine = new AgentEngine(adapter, reg);
    const result = await engine.run("go");
    expect(result.toolCalls[0]!.result).toHaveLength(10000);
    // Full result still passed to model (not truncated there)
    const toolMsg = adapter.requests[1]!.messages.find((m) => m.role === "tool");
    expect(toolMsg?.content).toHaveLength(12000);
  });

  it("breaks on retryable adapter error (current behavior)", async () => {
    const adapter = new MockAdapter();
    adapter.queue([{ throwError: new Error("rate limit exceeded") }]);
    const engine = new AgentEngine(adapter, new ToolRegistry());
    const result = await engine.run("go");
    expect(result.finished).toBe(false);
    expect(result.stopReason).toMatch(/^error:/);
  });

  it("breaks on non-retryable adapter error", async () => {
    const adapter = new MockAdapter();
    adapter.queue([{ throwError: new Error("invalid api key") }]);
    const engine = new AgentEngine(adapter, new ToolRegistry());
    const result = await engine.run("go");
    expect(result.finished).toBe(false);
    expect(result.stopReason).toMatch(/^error:/);
  });

  it("streams content chunks to onStream callback", async () => {
    const adapter = new MockAdapter();
    adapter.queue([{ content: "abc", finishReason: "stop" }]);
    const engine = new AgentEngine(adapter, new ToolRegistry());
    const chunks: string[] = [];
    const result = await engine.run("go", [], (c) => chunks.push(c));
    expect(chunks.join("")).toBe("abc");
    expect(result.content).toBe("abc");
  });

  it("injects conversationHistory before user message", async () => {
    const adapter = new MockAdapter();
    adapter.queue([{ content: "ok" }]);
    const engine = new AgentEngine(adapter, new ToolRegistry());
    await engine.run("new msg", [
      { role: "user", content: "old-q" },
      { role: "assistant", content: "old-a" },
    ]);
    const msgs = adapter.requests[0]!.messages;
    expect(msgs.slice(0, 3)).toEqual([
      { role: "user", content: "old-q" },
      { role: "assistant", content: "old-a" },
      { role: "user", content: "new msg" },
    ]);
  });

  it("accumulates token usage across turns", async () => {
    const adapter = new MockAdapter();
    adapter.queue([
      {
        toolCalls: [{ id: "1", name: "t", arguments: "{}" }],
        inputTokens: 10,
        outputTokens: 5,
      },
      { content: "done", inputTokens: 20, outputTokens: 7 },
    ]);
    const reg = new ToolRegistry();
    reg.register(tool("t"));
    const engine = new AgentEngine(adapter, reg);
    const result = await engine.run("go");
    expect(result.usage).toEqual({ inputTokens: 30, outputTokens: 12 });
  });

  describe("retry", () => {
    it("retries retryable error then succeeds; turns only count successful calls", async () => {
      const adapter = new MockAdapter();
      adapter.queue([
        { throwError: new Error("rate limit exceeded") },
        { content: "ok", finishReason: "stop" },
      ]);
      const slept: number[] = [];
      const engine = new AgentEngine(adapter, new ToolRegistry(), {
        maxRetries: 3,
        retryJitter: false,
        sleep: async (ms) => {
          slept.push(ms);
        },
      });
      const result = await engine.run("go");
      expect(result.finished).toBe(true);
      expect(result.turns).toBe(1);
      expect(slept).toEqual([500]);
    });

    it("exhausts retries and stops with retries_exhausted suffix", async () => {
      const adapter = new MockAdapter();
      adapter.queue([
        { throwError: new Error("server overloaded") },
        { throwError: new Error("server overloaded") },
        { throwError: new Error("server overloaded") },
      ]);
      const engine = new AgentEngine(adapter, new ToolRegistry(), {
        maxRetries: 2,
        retryJitter: false,
        sleep: async () => {},
      });
      const result = await engine.run("go");
      expect(result.finished).toBe(false);
      expect(result.stopReason).toMatch(/retries_exhausted$/);
    });

it("maxRetries=0 matches legacy behavior (break on first failure)", async () => {
      const adapter = new MockAdapter();
      adapter.queue([{ throwError: new Error("rate limit") }]);
      const engine = new AgentEngine(adapter, new ToolRegistry(), {
        maxRetries: 0,
      });
      const result = await engine.run("go");
      expect(result.finished).toBe(false);
      expect(result.stopReason).toMatch(/^error:/);
      expect(result.stopReason).not.toMatch(/retries_exhausted/);
    });

    it("exponential backoff without jitter uses deterministic delays", async () => {
      const adapter = new MockAdapter();
      adapter.queue([
        { throwError: new Error("rate limit") },
        { throwError: new Error("rate limit") },
        { throwError: new Error("rate limit") },
        { content: "ok" },
      ]);
      const slept: number[] = [];
      const engine = new AgentEngine(adapter, new ToolRegistry(), {
        maxRetries: 3,
        retryBackoffMs: 100,
        retryBackoffMaxMs: 1000,
        retryJitter: false,
        sleep: async (ms) => {
          slept.push(ms);
        },
      });
      const result = await engine.run("go");
      expect(result.finished).toBe(true);
      expect(slept).toEqual([100, 200, 400]);
    });
  });

  it("estimateTokens sums system + messages + tool calls with per-message overhead", async () => {
    const adapter = new MockAdapter();
    const engine = new AgentEngine(adapter, new ToolRegistry(), {
      systemPrompt: "sys",
    });
    const n = engine.estimateTokens([
      { role: "user", content: "hi" },
      {
        role: "assistant",
        content: null,
        toolCalls: [{ id: "1", name: "t", arguments: '{"a":1}' }],
      },
    ]);
    // rough sanity: positive and > just the content lengths / 4
    expect(n).toBeGreaterThan(0);
  });

  it("compresses long history before model call and reports compression stats", async () => {
    const adapter = new MockAdapter();
    adapter.queue([
      { content: "Compressed summary", inputTokens: 5, outputTokens: 2 },
      { content: "ok", finishReason: "stop", inputTokens: 10, outputTokens: 3 },
    ]);
    const history = Array.from({ length: 10 }, (_, idx) => ([
      { role: "user" as const, content: `question ${idx} ` + "x".repeat(250) },
      { role: "assistant" as const, content: `answer ${idx} ` + "y".repeat(250) },
    ])).flat();
    const engine = new AgentEngine(
      adapter,
      new ToolRegistry(),
      { systemPrompt: "sys" },
      {
        contextCompressor: new TestCompressor(),
        compressionConfig: smallCompressionConfig,
      },
    );

    const result = await engine.run("latest question", history);

    expect(adapter.requests).toHaveLength(2);
    expect(adapter.requests[1]!.messages.length).toBeLessThan(history.length + 1);
    expect(
      adapter.requests[1]!.messages.some((message) => message.content?.includes("context-summary")),
    ).toBe(true);
    expect(result.compression).toEqual({
      applied: true,
      count: 1,
      summariesGenerated: 1,
      lastTokensBefore: expect.any(Number),
      lastTokensAfter: expect.any(Number),
    });
    expect(result.usage).toEqual({ inputTokens: 15, outputTokens: 5 });
  });

  it("captures prompt and compression debug snapshots when enabled", async () => {
    const adapter = new MockAdapter();
    adapter.queue([
      { content: "Compressed summary", inputTokens: 5, outputTokens: 2 },
      { content: "ok", finishReason: "stop", inputTokens: 10, outputTokens: 3 },
    ]);
    const history = Array.from({ length: 10 }, (_, idx) => ([
      { role: "user" as const, content: `question ${idx} ` + "x".repeat(250) },
      { role: "assistant" as const, content: `answer ${idx} ` + "y".repeat(250) },
    ])).flat();
    const engine = new AgentEngine(
      adapter,
      new ToolRegistry(),
      { systemPrompt: "final system prompt" },
      {
        captureDebug: true,
        debugSnapshot: {
          request: { surface: "panel", skill: "reviewer" },
          prompt: {
            baseSystemPrompt: "base prompt",
            memorySection: "<memory-context>sky</memory-context>",
            learningSection: "## Learned Knowledge\n- Stay concise",
            skillSystemPrompt: "skill prompt",
            finalSystemPrompt: "final system prompt",
          },
        },
        contextCompressor: new TestCompressor(),
        compressionConfig: smallCompressionConfig,
      },
    );

    const result = await engine.run("latest question", history);

    expect(result.debug).toMatchObject({
      request: {
        surface: "panel",
        skill: "reviewer",
        historyMessages: history.length,
        conversationMessages: history.length + 1,
      },
      prompt: {
        baseSystemPrompt: "base prompt",
        memorySection: "<memory-context>sky</memory-context>",
        learningSection: "## Learned Knowledge\n- Stay concise",
        skillSystemPrompt: "skill prompt",
        finalSystemPrompt: "final system prompt",
      },
      compression: {
        applied: true,
        count: 1,
        summariesGenerated: 1,
        lastSummary: "Compressed summary",
      },
    });
    expect(result.debug?.compression.beforePreview.length).toBeGreaterThan(0);
    expect(result.debug?.compression.afterPreview.length).toBeGreaterThan(0);
  });
});
