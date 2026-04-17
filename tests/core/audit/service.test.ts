import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { AuditService } from "../../../src/core/audit/service.js";
import { DatabaseManager } from "../../../src/core/persistence/database.js";

describe("AuditService", () => {
  let service: AuditService;
  let db: DatabaseManager;
  let dbPath: string;

  beforeEach(async () => {
    DatabaseManager.resetInstance();
    dbPath = path.join(process.cwd(), "tests", ".tmp", `audit-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`);
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    db = DatabaseManager.getInstance();
    await db.init(dbPath);
    service = new AuditService(db);
  });

  afterEach(() => {
    db.close();
    DatabaseManager.resetInstance();
    if (fs.existsSync(dbPath)) {
      fs.unlinkSync(dbPath);
    }
  });

  it("appends an entry", () => {
    const entry = service.append({
      sessionId: "s1",
      toolName: "web_search",
      toolArgs: '{"query": "test"}',
      approvalStatus: "auto_approved",
    });

    expect(entry.id).toMatch(/^audit_/);
    expect(entry.sessionId).toBe("s1");
    expect(entry.toolName).toBe("web_search");
    expect(entry.timestamp).toBeInstanceOf(Date);
  });

  it("queries by session ID", () => {
    service.append({ sessionId: "s1", toolName: "t1", toolArgs: "{}", approvalStatus: "auto_approved" });
    service.append({ sessionId: "s2", toolName: "t2", toolArgs: "{}", approvalStatus: "auto_approved" });
    service.append({ sessionId: "s1", toolName: "t3", toolArgs: "{}", approvalStatus: "approved" });

    const results = service.query({ sessionId: "s1" });
    expect(results).toHaveLength(2);
  });

  it("queries by tool name", () => {
    service.append({ sessionId: "s1", toolName: "web_search", toolArgs: "{}", approvalStatus: "auto_approved" });
    service.append({ sessionId: "s1", toolName: "calculator", toolArgs: "{}", approvalStatus: "auto_approved" });

    const results = service.query({ toolName: "web_search" });
    expect(results).toHaveLength(1);
    expect(results[0]!.toolName).toBe("web_search");
  });

  it("queries by approval status", () => {
    service.append({ sessionId: "s1", toolName: "t1", toolArgs: "{}", approvalStatus: "pending" });
    service.append({ sessionId: "s1", toolName: "t2", toolArgs: "{}", approvalStatus: "approved" });
    service.append({ sessionId: "s1", toolName: "t3", toolArgs: "{}", approvalStatus: "denied" });

    const pending = service.query({ approvalStatus: "pending" });
    expect(pending).toHaveLength(1);
  });

  it("queries by time range", () => {
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 3600000);

    service.append({ sessionId: "s1", toolName: "t1", toolArgs: "{}", approvalStatus: "auto_approved" });

    const results = service.query({ fromTime: oneHourAgo, toTime: now });
    expect(results.length).toBeGreaterThanOrEqual(1);
  });

  it("paginates with limit and offset", () => {
    for (let i = 0; i < 10; i++) {
      service.append({ sessionId: "s1", toolName: `t${i}`, toolArgs: "{}", approvalStatus: "auto_approved" });
    }

    const page1 = service.query({ limit: 3, offset: 0 });
    const page2 = service.query({ limit: 3, offset: 3 });
    expect(page1).toHaveLength(3);
    expect(page2).toHaveLength(3);
  });

  it("sorts by timestamp descending", () => {
    service.append({ sessionId: "s1", toolName: "first", toolArgs: "{}", approvalStatus: "auto_approved" });
    service.append({ sessionId: "s1", toolName: "second", toolArgs: "{}", approvalStatus: "auto_approved" });

    const results = service.query({});
    expect(results[0]!.toolName).toBe("second");
    expect(results[1]!.toolName).toBe("first");
  });

  it("computes statistics", () => {
    service.append({ sessionId: "s1", toolName: "web_search", toolArgs: "{}", approvalStatus: "auto_approved", costUsd: 0.01 });
    service.append({ sessionId: "s1", toolName: "web_search", toolArgs: "{}", approvalStatus: "auto_approved", costUsd: 0.02 });
    service.append({ sessionId: "s1", toolName: "calculator", toolArgs: "{}", approvalStatus: "denied" });

    const stats = service.getStats();
    expect(stats.totalEntries).toBe(3);
    expect(stats.byTool["web_search"]).toBe(2);
    expect(stats.byTool["calculator"]).toBe(1);
    expect(stats.byStatus.auto_approved).toBe(2);
    expect(stats.byStatus.denied).toBe(1);
    expect(stats.totalCostUsd).toBe(0.03);
  });

  it("filters stats by agent", () => {
    service.append({ sessionId: "s1", agentId: "a1", toolName: "t1", toolArgs: "{}", approvalStatus: "auto_approved" });
    service.append({ sessionId: "s1", agentId: "a2", toolName: "t2", toolArgs: "{}", approvalStatus: "auto_approved" });

    const stats = service.getStats({ agentId: "a1" });
    expect(stats.totalEntries).toBe(1);
  });

  it("gets entry by ID", () => {
    const entry = service.append({ sessionId: "s1", toolName: "t1", toolArgs: "{}", approvalStatus: "auto_approved" });
    const found = service.getById(entry.id);
    expect(found).toBeDefined();
    expect(found!.id).toBe(entry.id);
  });

  it("counts entries", () => {
    service.append({ sessionId: "s1", toolName: "t1", toolArgs: "{}", approvalStatus: "auto_approved" });
    service.append({ sessionId: "s1", toolName: "t2", toolArgs: "{}", approvalStatus: "auto_approved" });
    service.append({ sessionId: "s2", toolName: "t3", toolArgs: "{}", approvalStatus: "auto_approved" });

    expect(service.count()).toBe(3);
    expect(service.count({ sessionId: "s1" })).toBe(2);
  });

  it("tracks size", () => {
    expect(service.size).toBe(0);
    service.append({ sessionId: "s1", toolName: "t1", toolArgs: "{}", approvalStatus: "auto_approved" });
    expect(service.size).toBe(1);
  });

  it("persists audit entries across database reopen", async () => {
    const entry = service.append({
      sessionId: "s1",
      toolName: "persisted",
      toolArgs: "{}",
      approvalStatus: "approved",
    });
    db.close();

    DatabaseManager.resetInstance();
    const reopened = DatabaseManager.getInstance();
    await reopened.init(dbPath);
    const reopenedService = new AuditService(reopened);

    expect(reopenedService.getById(entry.id)?.toolName).toBe("persisted");
    expect(reopenedService.count()).toBe(1);

    reopened.close();
    DatabaseManager.resetInstance();
  });
});
