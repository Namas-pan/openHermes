/** Budget service types. */

export interface Budget {
  budgetId: string;
  agentId: string;
  monthlyLimitUsd: number;
  consumedUsd: number;
  alertThreshold: number;
  resetDay: number;
  lastResetAt: Date | null;
  createdAt: Date;
}

export interface BudgetCreateInput {
  budgetId: string;
  agentId: string;
  monthlyLimitUsd: number;
  alertThreshold?: number;
  resetDay?: number;
}

export interface BudgetStatus {
  budgetId: string;
  agentId: string;
  limit: number;
  consumed: number;
  remaining: number;
  usagePercent: number;
  isOverBudget: boolean;
  isNearLimit: boolean;
}

export interface BudgetRecord {
  budgetId: string;
  amount: number;
  description: string;
  sessionId?: string;
  model?: string;
  timestamp: Date;
}
