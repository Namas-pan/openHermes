/** Insights engine types — 6-dimension analytics. */

export interface OverviewStats {
  totalSessions: number;
  totalMessages: number;
  totalToolCalls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  estimatedCostUsd: number;
  activeDurationMs: number;
  avgSessionDurationMs: number;
}

export interface ModelBreakdown {
  model: string;
  sessions: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface PlatformBreakdown {
  source: string;
  sessions: number;
  messages: number;
  toolCalls: number;
}

export interface ToolBreakdown {
  toolName: string;
  callCount: number;
  percentage: number;
}

export interface ActivityPatterns {
  byDayOfWeek: Record<string, number>;
  byHour: Record<number, number>;
  busiestDay: string;
  busiestHour: number;
  activeDays: number;
  longestStreak: number;
}

export interface NotableSession {
  sessionId: string;
  title?: string;
  model?: string;
  metric: string;
  value: number;
}

export interface InsightsReport {
  overview: OverviewStats;
  modelBreakdown: ModelBreakdown[];
  platformBreakdown: PlatformBreakdown[];
  toolBreakdown: ToolBreakdown[];
  activityPatterns: ActivityPatterns;
  notableSessions: NotableSession[];
}
