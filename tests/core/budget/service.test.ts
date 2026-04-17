import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { BudgetService } from "../../../src/core/budget/service.js";
import { DatabaseManager } from "../../../src/core/persistence/database.js";

describe("BudgetService", () => {
  let service: BudgetService;
  let db: DatabaseManager;
  let dbPath: string;

  beforeEach(async () => {
    DatabaseManager.resetInstance();
    dbPath = path.join(process.cwd(), "tests", ".tmp", `budget-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`);
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    db = DatabaseManager.getInstance();
    await db.init(dbPath);
    service = new BudgetService(db);
  });

  afterEach(() => {
    db.close();
    DatabaseManager.resetInstance();
    if (fs.existsSync(dbPath)) {
      fs.unlinkSync(dbPath);
    }
  });

  it("creates a budget", () => {
    const budget = service.create({
      budgetId: "b1",
      agentId: "agent-1",
      monthlyLimitUsd: 100,
    });
    expect(budget.budgetId).toBe("b1");
    expect(budget.agentId).toBe("agent-1");
    expect(budget.monthlyLimitUsd).toBe(100);
    expect(budget.consumedUsd).toBe(0);
  });

  it("rejects duplicate budget ID", () => {
    service.create({ budgetId: "dup", agentId: "a1", monthlyLimitUsd: 50 });
    expect(() => service.create({ budgetId: "dup", agentId: "a2", monthlyLimitUsd: 50 })).toThrow("already exists");
  });

  it("returns budget status", () => {
    service.create({ budgetId: "s1", agentId: "a1", monthlyLimitUsd: 100 });
    const status = service.getStatus("s1")!;
    expect(status.limit).toBe(100);
    expect(status.consumed).toBe(0);
    expect(status.remaining).toBe(100);
    expect(status.usagePercent).toBe(0);
    expect(status.isOverBudget).toBe(false);
    expect(status.isNearLimit).toBe(false);
  });

  it("returns null for nonexistent budget", () => {
    expect(service.getStatus("nope")).toBeNull();
  });

  it("records spending", () => {
    service.create({ budgetId: "r1", agentId: "a1", monthlyLimitUsd: 100 });
    const withinLimit = service.record("r1", 30, "API call");
    expect(withinLimit).toBe(true);

    const status = service.getStatus("r1")!;
    expect(status.consumed).toBe(30);
    expect(status.remaining).toBe(70);
    expect(status.usagePercent).toBe(30);
  });

  it("detects over-budget", () => {
    service.create({ budgetId: "over", agentId: "a1", monthlyLimitUsd: 10 });
    const withinLimit = service.record("over", 15, "expensive call");
    expect(withinLimit).toBe(false);

    const status = service.getStatus("over")!;
    expect(status.isOverBudget).toBe(true);
  });

  it("detects near-limit", () => {
    service.create({ budgetId: "near", agentId: "a1", monthlyLimitUsd: 100, alertThreshold: 0.8 });
    service.record("near", 85, "call");
    const status = service.getStatus("near")!;
    expect(status.isNearLimit).toBe(true);
  });

  it("checks canSpend", () => {
    service.create({ budgetId: "cs", agentId: "a1", monthlyLimitUsd: 50 });
    expect(service.canSpend("cs", 30)).toBe(true);
    expect(service.canSpend("cs", 60)).toBe(false);
    expect(service.canSpend("nonexistent", 10)).toBe(false);
  });

  it("returns spending records", () => {
    service.create({ budgetId: "rec", agentId: "a1", monthlyLimitUsd: 1000 });
    service.record("rec", 10, "call 1", { model: "gpt-4o" });
    service.record("rec", 20, "call 2", { model: "claude-sonnet-4-6" });

    const records = service.getRecords("rec");
    expect(records).toHaveLength(2);
    expect(records[0]!.amount).toBe(10);
    expect(records[1]!.amount).toBe(20);
  });

  it("aggregates spending by model", () => {
    service.create({ budgetId: "agg", agentId: "a1", monthlyLimitUsd: 1000 });
    service.record("agg", 10, "call", { model: "gpt-4o" });
    service.record("agg", 15, "call", { model: "gpt-4o" });
    service.record("agg", 20, "call", { model: "claude-sonnet-4-6" });

    const byModel = service.getSpendingByModel("agg");
    expect(byModel["gpt-4o"]).toBe(25);
    expect(byModel["claude-sonnet-4-6"]).toBe(20);
  });

  it("lists all budgets", () => {
    service.create({ budgetId: "b1", agentId: "a1", monthlyLimitUsd: 100 });
    service.create({ budgetId: "b2", agentId: "a2", monthlyLimitUsd: 200 });
    const all = service.listBudgets();
    expect(all).toHaveLength(2);
  });

  it("persists budgets and records across database reopen", async () => {
    service.create({ budgetId: "persist", agentId: "a1", monthlyLimitUsd: 100 });
    service.record("persist", 12.5, "call", { sessionId: "s1", model: "gpt-4o" });
    db.close();

    DatabaseManager.resetInstance();
    const reopened = DatabaseManager.getInstance();
    await reopened.init(dbPath);
    const reopenedService = new BudgetService(reopened);

    const status = reopenedService.getStatus("persist");
    expect(status?.consumed).toBe(12.5);
    expect(reopenedService.getRecords("persist")).toHaveLength(1);

    reopened.close();
    DatabaseManager.resetInstance();
  });
});
