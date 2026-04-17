import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SessionStore } from "../../../src/core/session/store.js";

describe("SessionStore", () => {
  let store: SessionStore;

  beforeEach(async () => {
    store = await SessionStore.create();
  });

  afterEach(() => {
    store?.close();
  });

  // ── Session CRUD ──

  it("creates and retrieves a session", async () => {
    store.createSession({ id: "s1", source: "cli", model: "claude-opus-4-6", agentId: "a1" });
    const session = store.getSession("s1");
    expect(session).not.toBeNull();
    expect(session!.id).toBe("s1");
    expect(session!.source).toBe("cli");
    expect(session!.model).toBe("claude-opus-4-6");
    expect(session!.agentId).toBe("a1");
  });

  it("returns null for nonexistent session", () => {
    expect(store.getSession("nonexistent")).toBeNull();
  });

  it("stores extended columns (agentId, budgetId)", async () => {
    store.createSession({
      id: "s2", source: "telegram", agentId: "reviewer", budgetId: "b1",
    });
    const session = store.getSession("s2");
    expect(session!.agentId).toBe("reviewer");
    expect(session!.budgetId).toBe("b1");
  });

  it("stores parent session chain", async () => {
    store.createSession({ id: "parent", source: "cli" });
    store.createSession({ id: "child", source: "cli", parentSessionId: "parent" });
    const child = store.getSession("child");
    expect(child!.parentSessionId).toBe("parent");
  });

  // ── Messages ──

  it("appends and retrieves messages", async () => {
    store.createSession({ id: "s1", source: "cli" });

    store.appendMessage("s1", { role: "user", content: "Hello" });
    store.appendMessage("s1", { role: "assistant", content: "Hi there!", tokenCount: 10 });

    const messages = store.getMessages("s1");
    expect(messages).toHaveLength(2);
    expect(messages[0]!.role).toBe("user");
    expect(messages[1]!.role).toBe("assistant");
    expect(messages[1]!.tokenCount).toBe(10);
  });

  it("increments message count on append", async () => {
    store.createSession({ id: "s1", source: "cli" });
    store.appendMessage("s1", { role: "user", content: "msg1" });
    store.appendMessage("s1", { role: "user", content: "msg2" });

    const session = store.getSession("s1");
    expect(session!.messageCount).toBe(2);
  });

  it("returns empty messages for nonexistent session", () => {
    const messages = store.getMessages("nonexistent");
    expect(messages).toHaveLength(0);
  });

  // ── End Session ──

  it("ends a session with token counts and cost", async () => {
    store.createSession({ id: "s1", source: "cli" });
    store.endSession("s1", {
      inputTokens: 100,
      outputTokens: 50,
      estimatedCostUsd: 0.003,
      endReason: "completed",
    });

    const session = store.getSession("s1");
    expect(session!.inputTokens).toBe(100);
    expect(session!.outputTokens).toBe(50);
    expect(session!.estimatedCostUsd).toBeCloseTo(0.003);
    expect(session!.endReason).toBe("completed");
    expect(session!.endedAt).not.toBeNull();
  });

  // ── Full-text search ──

  it("searches messages by content", async () => {
    store.createSession({ id: "s1", source: "cli" });
    store.appendMessage("s1", { role: "user", content: "PostgreSQL version 14.2" });
    store.appendMessage("s1", { role: "assistant", content: "The database is running PG 14.2" });

    const { results, total } = store.search("PostgreSQL");
    expect(total).toBeGreaterThanOrEqual(1);
    expect(results.some((r) => r.contentSnippet.includes("PostgreSQL"))).toBe(true);
  });

  it("returns empty results for empty query", () => {
    const { results, total } = store.search("");
    expect(total).toBe(0);
    expect(results).toHaveLength(0);
  });

  // ── Persistence ──

  it("persists data to a file and reloads", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const os = await import("node:os");

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "openhermes-test-"));
    const dbPath = path.join(tmpDir, "test.db");

    const store1 = await SessionStore.create(dbPath);
    store1.createSession({ id: "persist-test", source: "cli", model: "gpt-4o" });
    store1.appendMessage("persist-test", { role: "user", content: "persisted message" });
    store1.close();

    // Reload
    const store2 = await SessionStore.create(dbPath);
    const session = store2.getSession("persist-test");
    expect(session).not.toBeNull();
    expect(session!.model).toBe("gpt-4o");

    const messages = store2.getMessages("persist-test");
    expect(messages).toHaveLength(1);
    expect(messages[0]!.content).toBe("persisted message");

    store2.close();

    // Cleanup
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
