import { describe, it, expect } from "vitest";
import { InsightsEngine } from "../../../src/core/insights/engine.js";
import type { Session, Message } from "../../../src/core/session/types.js";

function makeSession(overrides: Partial<Session> & { id: string }): Session {
  return {
    source: "cli",
    userId: null,
    model: null,
    parentSessionId: null,
    agentId: null,
    budgetId: null,
    approvalRequired: false,
    title: null,
    startedAt: Date.now() / 1000 - 3600,
    endedAt: Date.now() / 1000,
    endReason: "completed",
    messageCount: 0,
    toolCallCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    billingProvider: null,
    billingBaseUrl: null,
    estimatedCostUsd: null,
    ...overrides,
  };
}

function makeMessage(overrides: Partial<Message> & { sessionId: string }): Message {
  return {
    id: Math.floor(Math.random() * 10000),
    role: "user",
    content: null,
    toolCallId: null,
    toolCalls: null,
    toolName: null,
    timestamp: Date.now() / 1000,
    tokenCount: null,
    finishReason: null,
    reasoning: null,
    ...overrides,
  };
}

describe("InsightsEngine", () => {
  const engine = new InsightsEngine();

  it("computes overview stats", () => {
    const sessions = [
      makeSession({ id: "s1", inputTokens: 1000, outputTokens: 500 }),
      makeSession({ id: "s2", inputTokens: 2000, outputTokens: 1000 }),
    ];
    const messages = [
      makeMessage({ sessionId: "s1", role: "user", content: "Hi" }),
      makeMessage({ sessionId: "s1", role: "assistant", content: "Hello" }),
    ];

    const report = engine.generateReport(sessions, messages);
    expect(report.overview.totalSessions).toBe(2);
    expect(report.overview.totalMessages).toBe(2);
    expect(report.overview.inputTokens).toBe(3000);
    expect(report.overview.outputTokens).toBe(1500);
  });

  it("computes model breakdown", () => {
    const sessions = [
      makeSession({ id: "s1", model: "gpt-4o", inputTokens: 1000, outputTokens: 500 }),
      makeSession({ id: "s2", model: "gpt-4o", inputTokens: 2000, outputTokens: 1000 }),
      makeSession({ id: "s3", model: "claude-sonnet-4-6", inputTokens: 500, outputTokens: 250 }),
    ];

    const report = engine.generateReport(sessions, []);
    expect(report.modelBreakdown).toHaveLength(2);
    expect(report.modelBreakdown[0]!.model).toBe("gpt-4o"); // Most tokens first
    expect(report.modelBreakdown[0]!.sessions).toBe(2);
  });

  it("computes platform breakdown", () => {
    const sessions = [
      makeSession({ id: "s1", source: "cli" }),
      makeSession({ id: "s2", source: "telegram" }),
      makeSession({ id: "s3", source: "cli" }),
    ];
    const messages = [
      makeMessage({ sessionId: "s1", role: "user" }),
      makeMessage({ sessionId: "s2", role: "user" }),
    ];

    const report = engine.generateReport(sessions, messages);
    expect(report.platformBreakdown.length).toBeGreaterThanOrEqual(2);
    const cli = report.platformBreakdown.find((p) => p.source === "cli");
    expect(cli!.sessions).toBe(2);
  });

  it("computes tool breakdown from tool messages", () => {
    const messages = [
      makeMessage({ sessionId: "s1", role: "tool", toolName: "bash" }),
      makeMessage({ sessionId: "s1", role: "tool", toolName: "bash" }),
      makeMessage({ sessionId: "s1", role: "tool", toolName: "read_file" }),
      makeMessage({
        sessionId: "s1",
        role: "assistant",
        toolCalls: JSON.stringify([{ name: "write_file" }]),
      }),
    ];

    const report = engine.generateReport([], messages);
    expect(report.toolBreakdown.length).toBeGreaterThanOrEqual(3);
    const bash = report.toolBreakdown.find((t) => t.toolName === "bash");
    expect(bash!.callCount).toBe(2);
    expect(bash!.percentage).toBeGreaterThan(0);
  });

  it("computes activity patterns", () => {
    const now = Date.now() / 1000;
    const sessions = [
      makeSession({ id: "s1", startedAt: now - 86400 }),
      makeSession({ id: "s2", startedAt: now - 86400 }),
      makeSession({ id: "s3", startedAt: now }),
    ];

    const report = engine.generateReport(sessions, []);
    expect(report.activityPatterns.busiestDay).toBeTruthy();
    expect(report.activityPatterns.busiestHour).toBeGreaterThanOrEqual(0);
    expect(report.activityPatterns.activeDays).toBeGreaterThanOrEqual(1);
  });

  it("computes notable sessions", () => {
    const sessions = [
      makeSession({
        id: "s1",
        messageCount: 50,
        inputTokens: 10000,
        outputTokens: 5000,
      }),
      makeSession({
        id: "s2",
        messageCount: 10,
        inputTokens: 1000,
        outputTokens: 500,
      }),
    ];

    const report = engine.generateReport(sessions, []);
    expect(report.notableSessions.length).toBeGreaterThan(0);

    const mostMessages = report.notableSessions.find((n) => n.metric === "most_messages");
    expect(mostMessages!.sessionId).toBe("s1");
    expect(mostMessages!.value).toBe(50);
  });

  it("handles empty data", () => {
    const report = engine.generateReport([], []);
    expect(report.overview.totalSessions).toBe(0);
    expect(report.overview.totalMessages).toBe(0);
    expect(report.modelBreakdown).toHaveLength(0);
    expect(report.toolBreakdown).toHaveLength(0);
    expect(report.notableSessions).toHaveLength(0);
  });
});
