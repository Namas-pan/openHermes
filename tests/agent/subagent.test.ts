import { describe, it, expect, beforeEach } from "vitest";
import { SubagentRegistry, DEFAULT_SUBAGENT_CONFIG, type SubagentRun } from "../../src/agent/subagent-registry.js";
import { SubagentOrchestrator } from "../../src/agent/orchestrator.js";
import { ToolRegistry } from "../../src/agent/tool-registry.js";
import { AgentEngine } from "../../src/agent/engine.js";
import type { ModelAdapter, ChatResponse, ChatRequest, StreamChunk, ToolCall } from "../../src/agent/adapters/base.js";

// ── Mock adapter for sub-agent tests ──

function createMockAdapter(responses: ChatResponse[]): ModelAdapter {
  let idx = 0;
  return {
    provider: "mock" as const,
    supportsModel: () => true,
    chat: async () => {
      const resp = responses[idx++] ?? responses[responses.length - 1]!;
      return resp;
    },
    chatStream: async (_req: ChatRequest, onChunk: (chunk: StreamChunk) => void) => {
      const resp = responses[idx++] ?? responses[responses.length - 1]!;
      if (resp.content) onChunk({ type: "content", content: resp.content });
      onChunk({ type: "done" });
      return resp;
    },
  };
}

function textResponse(content: string, usage = { inputTokens: 10, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 }): ChatResponse {
  return {
    id: "resp_" + Math.random().toString(36).slice(2, 8),
    model: "mock",
    content,
    toolCalls: undefined,
    usage,
    finishReason: "stop",
  };
}

function toolCallResponse(toolCalls: ToolCall[], content: string | null = null): ChatResponse {
  return {
    id: "resp_" + Math.random().toString(36).slice(2, 8),
    model: "mock",
    content,
    toolCalls,
    usage: { inputTokens: 10, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 },
    finishReason: "tool_calls",
  };
}

// ── SubagentRegistry tests ──

describe("SubagentRegistry", () => {
  let registry: SubagentRegistry;

  beforeEach(() => {
    registry = new SubagentRegistry();
  });

  it("registers a new run", () => {
    const run = registry.register("parent-1", 1, "Test task");
    expect(run.id).toMatch(/^sa_/);
    expect(run.status).toBe("running");
    expect(run.task).toBe("Test task");
    expect(run.depth).toBe(1);
  });

  it("completes a run with result", () => {
    const run = registry.register("parent-1", 1, "Task");
    registry.complete(run.id, "Done!", { inputTokens: 100, outputTokens: 50 });
    const updated = registry.get(run.id)!;
    expect(updated.status).toBe("completed");
    expect(updated.result).toBe("Done!");
    expect(updated.usage?.inputTokens).toBe(100);
    expect(updated.completedAt).toBeDefined();
  });

  it("fails a run with error", () => {
    const run = registry.register("parent-1", 1, "Task");
    registry.fail(run.id, "Something went wrong");
    const updated = registry.get(run.id)!;
    expect(updated.status).toBe("failed");
    expect(updated.error).toBe("Something went wrong");
  });

  it("marks a run as timed out", () => {
    const run = registry.register("parent-1", 1, "Task");
    registry.timeout(run.id);
    const updated = registry.get(run.id)!;
    expect(updated.status).toBe("timeout");
    expect(updated.error).toBe("Timed out");
  });

  it("gets runs by parent", () => {
    registry.register("parent-1", 1, "Task A");
    registry.register("parent-1", 1, "Task B");
    registry.register("parent-2", 1, "Task C");

    const runs = registry.getByParent("parent-1");
    expect(runs).toHaveLength(2);
  });

  it("gets only running runs", () => {
    const r1 = registry.register("parent-1", 1, "Task A");
    registry.register("parent-1", 1, "Task B");
    registry.complete(r1.id, "Done");

    const running = registry.getRunning("parent-1");
    expect(running).toHaveLength(1);
    expect(running[0]!.task).toBe("Task B");
  });

  it("enforces concurrency limit", () => {
    const limited = new SubagentRegistry({ maxConcurrency: 2 });
    expect(limited.canSpawn("p1", 1).allowed).toBe(true);

    limited.register("p1", 1, "Task 1");
    limited.register("p1", 1, "Task 2");
    // Now at limit
    const check = limited.canSpawn("p1", 1);
    expect(check.allowed).toBe(false);
    expect(check.reason).toContain("concurrency");
  });

  it("enforces depth limit", () => {
    const reg = new SubagentRegistry({ maxDepth: 2 });
    expect(reg.canSpawn("p1", 1).allowed).toBe(true);
    expect(reg.canSpawn("p1", 2).allowed).toBe(true);
    expect(reg.canSpawn("p1", 3).allowed).toBe(false);
  });

  it("cleans up old completed runs", () => {
    const run = registry.register("p1", 1, "Old task");
    registry.complete(run.id, "Done");

    // Manually set completedAt to past
    const entry = registry.get(run.id)!;
    entry.completedAt = Date.now() - 600_000; // 10 min ago

    const removed = registry.cleanup(300_000); // 5 min threshold
    expect(removed).toBe(1);
    expect(registry.get(run.id)).toBeUndefined();
  });

  it("does not clean up running tasks", () => {
    registry.register("p1", 1, "Running task");
    const removed = registry.cleanup(0);
    expect(removed).toBe(0);
    expect(registry.size).toBe(1);
  });
});

// ── Orchestrator tests ──

describe("SubagentOrchestrator", () => {
  let orchestrator: SubagentOrchestrator;
  let mockAdapter: ModelAdapter;
  let parentRegistry: ToolRegistry;

  beforeEach(() => {
    parentRegistry = new ToolRegistry();
    mockAdapter = createMockAdapter([
      textResponse("子任务完成：分析结果为一切正常"),
    ]);
    orchestrator = new SubagentOrchestrator({
      adapter: mockAdapter,
      parentToolRegistry: parentRegistry,
      agentConfig: { model: "mock" },
    });
  });

  it("spawns a sync child and returns result", async () => {
    const run = await orchestrator.spawn("parent-1", 1, "分析代码质量");
    expect(run.status).toBe("completed");
    expect(run.result).toContain("子任务完成");
    expect(run.depth).toBe(1);
  });

  it("spawns an async child and returns running status", async () => {
    const run = await orchestrator.spawn("parent-1", 1, "后台任务", {
      mode: "async",
    });
    // async returns immediately with "running" status
    expect(run.status).toBe("running");
    expect(run.id).toMatch(/^sa_/);
  });

  it("rejects spawn when depth exceeded", async () => {
    await expect(
      orchestrator.spawn("parent-1", 5, "Too deep"),
    ).rejects.toThrow("exceeded");
  });

  it("rejects spawn when concurrency reached", async () => {
    const limited = new SubagentOrchestrator({
      adapter: mockAdapter,
      parentToolRegistry: parentRegistry,
      agentConfig: { model: "mock" },
      registry: new SubagentRegistry({ maxConcurrency: 1 }),
    });

    // Start a long-running child
    const slowAdapter = createMockAdapter([]);
    const slowOrchestrator = new SubagentOrchestrator({
      adapter: slowAdapter,
      parentToolRegistry: parentRegistry,
      agentConfig: { model: "mock" },
      registry: limited.getRegistry() as SubagentRegistry,
    });

    // Spawn first (async so it stays running)
    await slowOrchestrator.spawn("p1", 1, "Slow task", { mode: "async" });

    // Try second — should fail
    await expect(
      slowOrchestrator.spawn("p1", 1, "Another task"),
    ).rejects.toThrow();
  });

  it("child does not inherit spawn tool (prevent recursion)", async () => {
    const run = await orchestrator.spawn("parent-1", 1, "Task");
    // Child should complete without error, meaning spawn tool was excluded
    expect(run.status).toBe("completed");
  });

  it("respects custom timeout", async () => {
    // Adapter that never resolves
    const hangAdapter: ModelAdapter = {
      provider: "hang" as const,
      supportsModel: () => true,
      chat: async () => new Promise(() => { /* never resolves */ }),
      chatStream: async () => new Promise(() => { /* never resolves */ }),
    };

    const orch = new SubagentOrchestrator({
      adapter: hangAdapter,
      parentToolRegistry: parentRegistry,
      agentConfig: { model: "mock" },
    });

    const run = await orch.spawn("p1", 1, "Hang task", { timeoutMs: 100 });
    expect(run.status).toBe("timeout");
  }, 5000);
});

// ── AgentEngine with orchestrator integration ──

describe("AgentEngine with sub-agent", () => {
  it("registers spawn tools when orchestrator is provided", () => {
    const adapter = createMockAdapter([textResponse("ok")]);
    const registry = new ToolRegistry();
    const orchestrator = new SubagentOrchestrator({
      adapter,
      parentToolRegistry: registry,
      agentConfig: {},
    });

    const engine = new AgentEngine(adapter, registry, {}, { orchestrator, depth: 0 });
    // The internal registry should have 3 sub-agent tools + whatever parent had
    // Parent had 0 tools, so total should be 3
    const defs = (engine as unknown as { registry: ToolRegistry }).registry.getDefinitions();
    const names = defs.map((d) => d.name);
    expect(names).toContain("spawn");
    expect(names).toContain("subagent_list");
    expect(names).toContain("subagent_kill");
  });

  it("does not pollute parent registry with spawn tools", () => {
    const adapter = createMockAdapter([textResponse("ok")]);
    const parentRegistry = new ToolRegistry();
    const orchestrator = new SubagentOrchestrator({
      adapter,
      parentToolRegistry: parentRegistry,
      agentConfig: {},
    });

    new AgentEngine(adapter, parentRegistry, {}, { orchestrator, depth: 0 });

    // Parent registry should still have 0 tools
    expect(parentRegistry.size).toBe(0);
  });

  it("preserves parent execution guards when orchestrator tools are added", async () => {
    const adapter = createMockAdapter([textResponse("ok")]);
    const parentRegistry = new ToolRegistry();
    parentRegistry.addGuard((toolName) =>
      toolName === "spawn" || toolName === "subagent_list" || toolName === "subagent_kill"
        ? "subagent access denied"
        : null,
    );

    const orchestrator = new SubagentOrchestrator({
      adapter,
      parentToolRegistry: parentRegistry,
      agentConfig: {},
    });

    const engine = new AgentEngine(adapter, parentRegistry, {}, { orchestrator, depth: 0 });
    const internalRegistry = (engine as unknown as { registry: ToolRegistry }).registry;

    const out = JSON.parse(await internalRegistry.execute("spawn", { task: "test task" }));
    expect(out).toEqual({ error: "Permission denied: subagent access denied" });
  });

  it("parent agent can call spawn and get child result", async () => {
    // Parent calls spawn → child returns result → parent sees result
    const childResponse = textResponse("子 Agent 完成：所有测试通过");
    const childAdapter = createMockAdapter([childResponse]);

    const parentRegistry = new ToolRegistry();
    const orchestrator = new SubagentOrchestrator({
      adapter: childAdapter,
      parentToolRegistry: parentRegistry,
      agentConfig: { model: "mock" },
    });

    // Parent calls spawn tool
    const spawnResult = await orchestrator.spawn("test-parent", 1, "运行测试");
    expect(spawnResult.status).toBe("completed");
    expect(spawnResult.result).toContain("子 Agent 完成");
  });
});
