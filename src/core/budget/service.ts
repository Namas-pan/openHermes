/** Budget service - per-agent monthly budget tracking.
 *
 * Tracks API spending per agent, enforces limits, and provides usage reports.
 * Uses the shared database when available and falls back to in-memory storage
 * only when no persistence layer is provided.
 */

import type { DatabaseApi } from "../persistence/database.js";
import { DatabaseManager } from "../persistence/database.js";
import type { Budget, BudgetCreateInput, BudgetStatus, BudgetRecord } from "./types.js";

type BudgetStorage = DatabaseManager | DatabaseApi | undefined;

export class BudgetService {
  private budgets: Map<string, Budget> = new Map();
  private records: BudgetRecord[] = [];
  private db: DatabaseApi | null = null;
  private dbManager: DatabaseManager | null = null;

  constructor(storage?: BudgetStorage) {
    if (storage instanceof DatabaseManager) {
      this.dbManager = storage;
      this.db = storage.getDb();
      return;
    }
    this.db = storage ?? null;
  }

  /** Create a new budget. */
  create(input: BudgetCreateInput): Budget {
    if (!this.db) {
      return this.createInMemory(input);
    }

    if (this.getBudgetRow(input.budgetId)) {
      throw new Error(`Budget "${input.budgetId}" already exists.`);
    }

    const now = Date.now();
    this.db.run(
      `INSERT INTO budgets
       (budget_id, agent_id, monthly_limit_usd, consumed_usd, alert_threshold, reset_day, last_reset_at, created_at)
       VALUES (?, ?, ?, 0, ?, ?, ?, ?)`,
      [
        input.budgetId,
        input.agentId,
        input.monthlyLimitUsd,
        input.alertThreshold ?? 0.8,
        input.resetDay ?? 1,
        null,
        now,
      ],
    );
    this.save();
    return this.getBudget(input.budgetId)!;
  }

  /** Get budget status. */
  getStatus(budgetId: string): BudgetStatus | null {
    if (!this.db) {
      return this.getStatusInMemory(budgetId);
    }

    const budget = this.getBudget(budgetId);
    if (!budget) return null;
    return this.toStatus(this.applyResetIfNeeded(budget));
  }

  /** Record spending against a budget. Returns true if within limit. */
  record(
    budgetId: string,
    amount: number,
    description: string,
    extras?: { sessionId?: string; model?: string },
  ): boolean {
    if (!this.db) {
      return this.recordInMemory(budgetId, amount, description, extras);
    }

    const budget = this.getBudget(budgetId);
    if (!budget) throw new Error(`Budget "${budgetId}" not found.`);

    const activeBudget = this.applyResetIfNeeded(budget);
    const wouldExceed = activeBudget.consumedUsd + amount > activeBudget.monthlyLimitUsd;

    this.withTransaction(() => {
      this.db!.run(
        "UPDATE budgets SET consumed_usd = ? WHERE budget_id = ?",
        [activeBudget.consumedUsd + amount, budgetId],
      );
      this.db!.run(
        `INSERT INTO budget_records
         (budget_id, amount, description, session_id, model, timestamp)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          budgetId,
          amount,
          description,
          extras?.sessionId ?? null,
          extras?.model ?? null,
          Date.now(),
        ],
      );
    });

    return !wouldExceed;
  }

  /** Check if a budget allows spending the given amount. */
  canSpend(budgetId: string, amount: number): boolean {
    if (!this.db) {
      return this.canSpendInMemory(budgetId, amount);
    }

    const budget = this.getBudget(budgetId);
    if (!budget) return false;
    const activeBudget = this.applyResetIfNeeded(budget);
    return activeBudget.consumedUsd + amount <= activeBudget.monthlyLimitUsd;
  }

  /** Get spending records for a budget. */
  getRecords(budgetId: string, limit = 100): BudgetRecord[] {
    if (!this.db) {
      return this.records
        .filter((r) => r.budgetId === budgetId)
        .slice(-limit);
    }

    const stmt = this.db.prepare(
      `SELECT budget_id, amount, description, session_id, model, timestamp
       FROM budget_records
       WHERE budget_id = ?
       ORDER BY id DESC
       LIMIT ?`,
    );
    stmt.bind([budgetId, limit]);
    const rows: BudgetRecord[] = [];
    try {
      while (stmt.step()) {
        rows.push(this.toRecord(stmt.getAsObject() as Record<string, unknown>));
      }
    } finally {
      stmt.free();
    }
    return rows.reverse();
  }

  /** Get total consumed for a budget. */
  getConsumed(budgetId: string): number {
    if (!this.db) {
      const budget = this.budgets.get(budgetId);
      if (!budget) return 0;
      this.checkResetInMemory(budget);
      return budget.consumedUsd;
    }

    const budget = this.getBudget(budgetId);
    if (!budget) return 0;
    return this.applyResetIfNeeded(budget).consumedUsd;
  }

  /** List all budgets. */
  listBudgets(): Budget[] {
    if (!this.db) {
      return Array.from(this.budgets.values()).map((b) => ({ ...b }));
    }

    const stmt = this.db.prepare(
      `SELECT budget_id, agent_id, monthly_limit_usd, consumed_usd, alert_threshold,
              reset_day, last_reset_at, created_at
       FROM budgets
       ORDER BY created_at DESC`,
    );
    const budgets: Budget[] = [];
    try {
      while (stmt.step()) {
        budgets.push(this.toBudget(stmt.getAsObject() as Record<string, unknown>));
      }
    } finally {
      stmt.free();
    }
    return budgets.map((budget) => this.applyResetIfNeeded(budget));
  }

  /** Get aggregated spending by model. */
  getSpendingByModel(budgetId: string): Record<string, number> {
    if (!this.db) {
      const result: Record<string, number> = {};
      for (const record of this.records) {
        if (record.budgetId !== budgetId || !record.model) continue;
        result[record.model] = (result[record.model] ?? 0) + record.amount;
      }
      return result;
    }

    const stmt = this.db.prepare(
      `SELECT model, SUM(amount) as total
       FROM budget_records
       WHERE budget_id = ? AND model IS NOT NULL
       GROUP BY model`,
    );
    stmt.bind([budgetId]);
    const result: Record<string, number> = {};
    try {
      while (stmt.step()) {
        const row = stmt.getAsObject() as Record<string, unknown>;
        const model = row.model as string | null;
        if (!model) continue;
        result[model] = Number(row.total ?? 0);
      }
    } finally {
      stmt.free();
    }
    return result;
  }

  private createInMemory(input: BudgetCreateInput): Budget {
    if (this.budgets.has(input.budgetId)) {
      throw new Error(`Budget "${input.budgetId}" already exists.`);
    }

    const budget: Budget = {
      budgetId: input.budgetId,
      agentId: input.agentId,
      monthlyLimitUsd: input.monthlyLimitUsd,
      consumedUsd: 0,
      alertThreshold: input.alertThreshold ?? 0.8,
      resetDay: input.resetDay ?? 1,
      lastResetAt: null,
      createdAt: new Date(),
    };

    this.budgets.set(input.budgetId, budget);
    return { ...budget };
  }

  private getStatusInMemory(budgetId: string): BudgetStatus | null {
    const budget = this.budgets.get(budgetId);
    if (!budget) return null;
    this.checkResetInMemory(budget);
    return this.toStatus(budget);
  }

  private recordInMemory(
    budgetId: string,
    amount: number,
    description: string,
    extras?: { sessionId?: string; model?: string },
  ): boolean {
    const budget = this.budgets.get(budgetId);
    if (!budget) throw new Error(`Budget "${budgetId}" not found.`);

    this.checkResetInMemory(budget);
    const wouldExceed = budget.consumedUsd + amount > budget.monthlyLimitUsd;
    budget.consumedUsd += amount;

    this.records.push({
      budgetId,
      amount,
      description,
      sessionId: extras?.sessionId,
      model: extras?.model,
      timestamp: new Date(),
    });

    return !wouldExceed;
  }

  private canSpendInMemory(budgetId: string, amount: number): boolean {
    const budget = this.budgets.get(budgetId);
    if (!budget) return false;
    this.checkResetInMemory(budget);
    return budget.consumedUsd + amount <= budget.monthlyLimitUsd;
  }

  private getBudget(budgetId: string): Budget | null {
    const row = this.getBudgetRow(budgetId);
    return row ? this.toBudget(row) : null;
  }

  private getBudgetRow(budgetId: string): Record<string, unknown> | null {
    if (!this.db) return null;
    const stmt = this.db.prepare(
      `SELECT budget_id, agent_id, monthly_limit_usd, consumed_usd, alert_threshold,
              reset_day, last_reset_at, created_at
       FROM budgets
       WHERE budget_id = ?`,
    );
    stmt.bind([budgetId]);
    try {
      if (!stmt.step()) return null;
      return stmt.getAsObject() as Record<string, unknown>;
    } finally {
      stmt.free();
    }
  }

  private toBudget(row: Record<string, unknown>): Budget {
    return {
      budgetId: row.budget_id as string,
      agentId: row.agent_id as string,
      monthlyLimitUsd: Number(row.monthly_limit_usd ?? 0),
      consumedUsd: Number(row.consumed_usd ?? 0),
      alertThreshold: Number(row.alert_threshold ?? 0.8),
      resetDay: Number(row.reset_day ?? 1),
      lastResetAt: row.last_reset_at == null ? null : new Date(Number(row.last_reset_at)),
      createdAt: new Date(Number(row.created_at)),
    };
  }

  private toRecord(row: Record<string, unknown>): BudgetRecord {
    return {
      budgetId: row.budget_id as string,
      amount: Number(row.amount ?? 0),
      description: row.description as string,
      sessionId: (row.session_id as string | null) ?? undefined,
      model: (row.model as string | null) ?? undefined,
      timestamp: new Date(Number(row.timestamp)),
    };
  }

  private toStatus(budget: Budget): BudgetStatus {
    const remaining = budget.monthlyLimitUsd - budget.consumedUsd;
    const usagePercent = budget.monthlyLimitUsd > 0
      ? (budget.consumedUsd / budget.monthlyLimitUsd) * 100
      : 0;

    return {
      budgetId: budget.budgetId,
      agentId: budget.agentId,
      limit: budget.monthlyLimitUsd,
      consumed: budget.consumedUsd,
      remaining: Math.max(0, remaining),
      usagePercent: Math.round(usagePercent * 100) / 100,
      isOverBudget: budget.consumedUsd >= budget.monthlyLimitUsd,
      isNearLimit: usagePercent >= budget.alertThreshold * 100,
    };
  }

  private applyResetIfNeeded(budget: Budget): Budget {
    if (!this.db) return budget;

    const next = this.computeResetBudget(budget);
    if (
      next.consumedUsd !== budget.consumedUsd ||
      next.lastResetAt?.getTime() !== budget.lastResetAt?.getTime()
    ) {
      this.db.run(
        "UPDATE budgets SET consumed_usd = ?, last_reset_at = ? WHERE budget_id = ?",
        [
          next.consumedUsd,
          next.lastResetAt ? next.lastResetAt.getTime() : null,
          next.budgetId,
        ],
      );
      this.save();
    }
    return next;
  }

  private checkResetInMemory(budget: Budget): void {
    const next = this.computeResetBudget(budget);
    budget.consumedUsd = next.consumedUsd;
    budget.lastResetAt = next.lastResetAt;
  }

  private computeResetBudget(budget: Budget): Budget {
    const now = new Date();
    if (budget.lastResetAt === null) {
      return { ...budget, lastResetAt: now };
    }

    const lastReset = new Date(budget.lastResetAt);
    const monthsDiff = (now.getFullYear() - lastReset.getFullYear()) * 12 +
      (now.getMonth() - lastReset.getMonth());

    if (monthsDiff >= 1 && now.getDate() >= budget.resetDay) {
      return {
        ...budget,
        consumedUsd: 0,
        lastResetAt: now,
      };
    }

    return budget;
  }

  private withTransaction<T>(fn: () => T): T {
    if (this.dbManager) {
      return this.dbManager.transaction(fn);
    }
    const result = fn();
    this.save();
    return result;
  }

  private save(): void {
    this.dbManager?.save();
  }
}
