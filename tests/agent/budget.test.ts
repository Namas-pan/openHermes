import { describe, it, expect } from "vitest";
import { IterationBudget } from "../../src/agent/budget.js";
import { AgentEngine } from "../../src/agent/engine.js";
import { ToolRegistry } from "../../src/agent/tool-registry.js";
import type { ModelAdapter, ChatResponse, ChatRequest, StreamChunk, ToolCall } from "../../src/agent/adapters/base.js";

// ── IterationBudget tests ──

describe("IterationBudget", () => {
  it("starts with correct remaining count", () => {
    const budget = new IterationBudget(10);
    expect(budget.remaining).toBe(10);
    expect(budget.max).toBe(10);
    expect(budget.isExhausted()).toBe(false);
  });

  it("consumes iterations correctly", () => {
    const budget = new IterationBudget(3);
    expect(budget.consume()).toBe(true);  // remaining=2
    expect(budget.consume()).toBe(true);  // remaining=1
    expect(budget.consume()).toBe(true);  // remaining=0
    expect(budget.consume()).toBe(false); // exhausted
    expect(budget.isExhausted()).toBe(true);
  });

  it("grace call is available once after exhaustion", () => {
    const budget = new IterationBudget(1);
    budget.consume(); // remaining=0
    expect(budget.isExhausted()).toBe(true);

    // Grace call available
    expect(budget.canGraceCall()).toBe(true);
    expect(budget.useGraceCall()).toBe(true);

    // Grace call used up
    expect(budget.canGraceCall()).toBe(false);
    expect(budget.useGraceCall()).toBe(false);
  });

  it("grace call not available when not exhausted", () => {
    const budget = new IterationBudget(5);
    budget.consume();
    expect(budget.isExhausted()).toBe(false);
    expect(budget.canGraceCall()).toBe(false);
  });

  it("reset restores to initial state", () => {
    const budget = new IterationBudget(2);
    budget.consume();
    budget.consume();
    expect(budget.isExhausted()).toBe(true);
    budget.useGraceCall();

    budget.reset();
    expect(budget.remaining).toBe(2);
    expect(budget.isExhausted()).toBe(false);
    expect(budget.canGraceCall()).toBe(false);
  });
});

// ── Abort signal test ──

describe("AgentEngine abort", () => {
  it("stops on abort signal", async () => {
    const controller = new AbortController();

    // Adapter that returns tool calls indefinitely but is slow
    let callCount = 0;
    const mockAdapter: ModelAdapter = {
      provider: "mock" as const,
      supportsModel: () => true,
      chat: async () => {
        callCount++;
        // Add delay so abort can fire
        await new Promise((r) => setTimeout(r, 20));
        return {
          id: `r${callCount}`,
          model: "mock",
          content: `Turn ${callCount}`,
          toolCalls: [{ id: `tc_${callCount}`, name: "test_tool", arguments: "{}" }],
          usage: { inputTokens: 10, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 },
          finishReason: "tool_calls",
        };
      },
      chatStream: async () => { throw new Error("not used"); },
    };

    const registry = new ToolRegistry();
    registry.register({
      definition: {
        name: "test_tool",
        description: "Test tool",
        parameters: { type: "object", properties: {} },
      },
      execute: async () => {
        await new Promise((r) => setTimeout(r, 10));
        return "tool result";
      },
    });

    const engine = new AgentEngine(mockAdapter, registry, { maxTurns: 100 }, {
      abortSignal: controller.signal,
    });

    // Abort after enough time for a few iterations
    setTimeout(() => controller.abort(), 80);

    const result = await engine.run("test message");
    expect(result.stopReason).toBe("aborted");
    expect(result.finished).toBe(false);
    expect(result.turns).toBeGreaterThan(0);
    expect(result.turns).toBeLessThan(100);
  });
});
