import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DatabaseManager } from "../../../src/core/persistence/database.js";
import { ApprovalManager } from "../../../src/core/security/approval.js";

describe("ApprovalManager", () => {
  let db: DatabaseManager;
  let dbPath: string;
  let manager: ApprovalManager;

  beforeEach(async () => {
    DatabaseManager.resetInstance();
    dbPath = path.join(process.cwd(), "tests", ".tmp", `approval-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`);
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    db = DatabaseManager.getInstance();
    await db.init(dbPath);
    manager = new ApprovalManager(db);
  });

  afterEach(() => {
    db.close();
    DatabaseManager.resetInstance();
    if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
  });

  it("creates a pending request and deduplicates identical attempts", () => {
    const first = manager.request({
      sessionId: "s1",
      toolName: "exec",
      toolArgs: { command: "echo hello" },
    });
    const second = manager.request({
      sessionId: "s1",
      toolName: "exec",
      toolArgs: { command: "echo hello" },
    });

    expect(first.outcome).toBe("pending");
    expect(first.created).toBe(true);
    expect(second.outcome).toBe("pending");
    expect(second.created).toBe(false);
    expect(second.request?.id).toBe(first.request?.id);
    expect(manager.countPending()).toBe(1);
  });

  it("approves once and consumes the rule after one matching execution", () => {
    const pending = manager.request({
      sessionId: "s1",
      toolName: "exec",
      toolArgs: { command: "echo once" },
    });
    const approval = manager.approve(pending.request!.id, "once", "tester");

    expect(approval?.rule.scope).toBe("once");

    const allowed = manager.request({
      sessionId: "s1",
      toolName: "exec",
      toolArgs: { command: "echo once" },
    });
    expect(allowed.outcome).toBe("approved");

    const next = manager.request({
      sessionId: "s1",
      toolName: "exec",
      toolArgs: { command: "echo once" },
    });
    expect(next.outcome).toBe("pending");
    expect(next.request?.id).not.toBe(pending.request?.id);
  });

  it("approves an entire session for the same tool", () => {
    const pending = manager.request({
      sessionId: "session-42",
      toolName: "file_write",
      toolArgs: { path: "a.txt", content: "hello" },
    });
    const approval = manager.approve(pending.request!.id, "session", "tester");

    expect(approval?.rule.scope).toBe("session");

    const sameSession = manager.request({
      sessionId: "session-42",
      toolName: "file_write",
      toolArgs: { path: "b.txt", content: "world" },
    });
    expect(sameSession.outcome).toBe("approved");

    const otherSession = manager.request({
      sessionId: "session-99",
      toolName: "file_write",
      toolArgs: { path: "b.txt", content: "world" },
    });
    expect(otherSession.outcome).toBe("pending");
  });

  it("approves a tool globally with always scope", () => {
    const pending = manager.request({
      sessionId: "s1",
      toolName: "apply_patch",
      toolArgs: { input: "*** Begin Patch\n*** End Patch\n" },
    });
    const approval = manager.approve(pending.request!.id, "always", "tester");

    expect(approval?.rule.scope).toBe("always");

    const otherSession = manager.request({
      sessionId: "s2",
      toolName: "apply_patch",
      toolArgs: { input: "*** Begin Patch\n*** End Patch\n" },
    });
    expect(otherSession.outcome).toBe("approved");
  });

  it("returns rejected for a denied request fingerprint", () => {
    const pending = manager.request({
      sessionId: "s1",
      toolName: "exec",
      toolArgs: { command: "echo denied" },
    });
    const rejected = manager.reject(pending.request!.id, "tester", "unsafe command");

    expect(rejected?.status).toBe("rejected");

    const retry = manager.request({
      sessionId: "s1",
      toolName: "exec",
      toolArgs: { command: "echo denied" },
    });
    expect(retry.outcome).toBe("rejected");
    expect(retry.request?.decisionReason).toBe("unsafe command");
  });
});
