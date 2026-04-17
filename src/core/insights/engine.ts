/** Insights engine — 6-dimension analytics from session data.
 *
 * Ported from Hermes insights.py.
 * Aggregates: overview, model breakdown, platform breakdown, tool usage,
 * activity patterns, and notable sessions.
 */

import type { Session, Message } from "../session/types.js";
import type {
  OverviewStats,
  ModelBreakdown,
  PlatformBreakdown,
  ToolBreakdown,
  ActivityPatterns,
  NotableSession,
  InsightsReport,
} from "./types.js";
import { estimateUsageCost } from "../models/pricing.js";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export class InsightsEngine {
  /** Generate a full insights report from session and message data. */
  generateReport(
    sessions: Session[],
    messages: Message[],
  ): InsightsReport {
    const completedSessions = sessions.filter((s) => s.endedAt !== null);
    const completedMessages = messages;

    return {
      overview: this.computeOverview(sessions, completedSessions, completedMessages),
      modelBreakdown: this.computeModelBreakdown(sessions),
      platformBreakdown: this.computePlatformBreakdown(sessions, completedMessages),
      toolBreakdown: this.computeToolBreakdown(completedMessages),
      activityPatterns: this.computeActivityPatterns(sessions),
      notableSessions: this.computeNotableSessions(sessions),
    };
  }

  private computeOverview(
    sessions: Session[],
    completedSessions: Session[],
    messages: Message[],
  ): OverviewStats {
    const totalSessions = sessions.length;
    const totalMessages = messages.length;
    const totalToolCalls = messages.filter(
      (m) => m.role === "tool" || m.toolCalls !== null,
    ).length;

    const inputTokens = sessions.reduce((sum, s) => sum + s.inputTokens, 0);
    const outputTokens = sessions.reduce((sum, s) => sum + s.outputTokens, 0);
    const cacheReadTokens = sessions.reduce((sum, s) => sum + s.cacheReadTokens, 0);
    const cacheWriteTokens = sessions.reduce((sum, s) => sum + s.cacheWriteTokens, 0);

    // Estimate cost
    let estimatedCostUsd = 0;
    for (const session of sessions) {
      if (session.estimatedCostUsd != null) {
        estimatedCostUsd += session.estimatedCostUsd;
      } else if (session.model) {
        const cost = estimateUsageCost(
          {
            inputTokens: session.inputTokens,
            outputTokens: session.outputTokens,
            cacheReadTokens: session.cacheReadTokens,
            cacheWriteTokens: session.cacheWriteTokens,
          },
          session.model,
        );
        estimatedCostUsd += cost.totalCostUsd;
      }
    }

    // Duration
    const totalDuration = completedSessions.reduce((sum, s) => {
      if (s.endedAt && s.startedAt) {
        return sum + (s.endedAt - s.startedAt) * 1000;
      }
      return sum;
    }, 0);

    const avgDuration =
      completedSessions.length > 0
        ? totalDuration / completedSessions.length
        : 0;

    return {
      totalSessions,
      totalMessages,
      totalToolCalls,
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      estimatedCostUsd,
      activeDurationMs: totalDuration,
      avgSessionDurationMs: avgDuration,
    };
  }

  private computeModelBreakdown(sessions: Session[]): ModelBreakdown[] {
    const byModel = new Map<string, {
      sessions: number;
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
      cost: number;
    }>();

    for (const session of sessions) {
      const model = session.model ?? "unknown";
      const existing = byModel.get(model) ?? {
        sessions: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        cost: 0,
      };

      existing.sessions++;
      existing.inputTokens += session.inputTokens;
      existing.outputTokens += session.outputTokens;
      existing.totalTokens += session.inputTokens + session.outputTokens;

      if (session.estimatedCostUsd != null) {
        existing.cost += session.estimatedCostUsd;
      }

      byModel.set(model, existing);
    }

    return Array.from(byModel.entries())
      .map(([model, data]) => ({
        model,
        ...data,
        estimatedCostUsd: data.cost,
      }))
      .sort((a, b) => b.totalTokens - a.totalTokens);
  }

  private computePlatformBreakdown(
    sessions: Session[],
    messages: Message[],
  ): PlatformBreakdown[] {
    const bySource = new Map<string, { sessions: number; messages: number; toolCalls: number }>();

    // Sessions by source
    for (const session of sessions) {
      const existing = bySource.get(session.source) ?? { sessions: 0, messages: 0, toolCalls: 0 };
      existing.sessions++;
      bySource.set(session.source, existing);
    }

    // Messages by session → source
    const sessionSourceMap = new Map<string, string>();
    for (const s of sessions) sessionSourceMap.set(s.id, s.source);

    for (const msg of messages) {
      const source = sessionSourceMap.get(msg.sessionId) ?? "unknown";
      const existing = bySource.get(source) ?? { sessions: 0, messages: 0, toolCalls: 0 };
      existing.messages++;
      if (msg.role === "tool" || msg.toolCalls) existing.toolCalls++;
      bySource.set(source, existing);
    }

    return Array.from(bySource.entries())
      .map(([source, data]) => ({ source, ...data }))
      .sort((a, b) => b.sessions - a.sessions);
  }

  private computeToolBreakdown(messages: Message[]): ToolBreakdown[] {
    const toolCounts = new Map<string, number>();

    for (const msg of messages) {
      // From tool results
      if (msg.role === "tool" && msg.toolName) {
        toolCounts.set(msg.toolName, (toolCounts.get(msg.toolName) ?? 0) + 1);
      }
      // From tool_calls in assistant messages
      if (msg.role === "assistant" && msg.toolCalls) {
        try {
          const calls = JSON.parse(msg.toolCalls) as Array<{ name?: string }>;
          for (const call of calls) {
            if (call.name) {
              toolCounts.set(call.name, (toolCounts.get(call.name) ?? 0) + 1);
            }
          }
        } catch {
          // Not valid JSON
        }
      }
    }

    const total = Array.from(toolCounts.values()).reduce((a, b) => a + b, 0);

    return Array.from(toolCounts.entries())
      .map(([toolName, callCount]) => ({
        toolName,
        callCount,
        percentage: total > 0 ? (callCount / total) * 100 : 0,
      }))
      .sort((a, b) => b.callCount - a.callCount);
  }

  private computeActivityPatterns(sessions: Session[]): ActivityPatterns {
    const byDay: Record<string, number> = {};
    const byHour: Record<number, number> = {};
    const activeDates = new Set<string>();

    // Initialize
    for (const day of DAY_NAMES) byDay[day] = 0;
    for (let h = 0; h < 24; h++) byHour[h] = 0;

    for (const session of sessions) {
      const date = new Date(session.startedAt * 1000);
      const dayName = DAY_NAMES[date.getDay()]!;
      const hour = date.getHours();
      const dateStr = date.toISOString().split("T")[0]!;

      byDay[dayName]++;
      byHour[hour]++;
      activeDates.add(dateStr);
    }

    // Find busiest day/hour
    const busiestDay = Object.entries(byDay).sort(([, a], [, b]) => b - a)[0]?.[0] ?? "Mon";
    const busiestHour = Number(
      Object.entries(byHour).sort(([, a], [, b]) => b - a)[0]?.[0] ?? 0,
    );

    // Calculate streak
    const sortedDates = Array.from(activeDates).sort();
    let longestStreak = 0;
    let currentStreak = 0;
    for (let i = 0; i < sortedDates.length; i++) {
      if (i === 0) {
        currentStreak = 1;
      } else {
        const prev = new Date(sortedDates[i - 1]!);
        const curr = new Date(sortedDates[i]!);
        const diffMs = curr.getTime() - prev.getTime();
        const diffDays = diffMs / (1000 * 60 * 60 * 24);
        currentStreak = diffDays <= 1.5 ? currentStreak + 1 : 1;
      }
      longestStreak = Math.max(longestStreak, currentStreak);
    }

    return {
      byDayOfWeek: byDay,
      byHour,
      busiestDay,
      busiestHour,
      activeDays: activeDates.size,
      longestStreak,
    };
  }

  private computeNotableSessions(sessions: Session[]): NotableSession[] {
    const notable: NotableSession[] = [];

    // Longest duration
    const byDuration = [...sessions]
      .filter((s) => s.endedAt != null)
      .sort((a, b) => (b.endedAt! - b.startedAt) - (a.endedAt! - a.startedAt));

    if (byDuration[0]) {
      notable.push({
        sessionId: byDuration[0].id,
        title: byDuration[0].title ?? undefined,
        model: byDuration[0].model ?? undefined,
        metric: "longest_duration",
        value: byDuration[0].endedAt! - byDuration[0].startedAt,
      });
    }

    // Most messages
    const byMessages = [...sessions].sort((a, b) => b.messageCount - a.messageCount);
    if (byMessages[0]) {
      notable.push({
        sessionId: byMessages[0].id,
        title: byMessages[0].title ?? undefined,
        metric: "most_messages",
        value: byMessages[0].messageCount,
      });
    }

    // Most tokens
    const byTokens = [...sessions].sort(
      (a, b) => (b.inputTokens + b.outputTokens) - (a.inputTokens + a.outputTokens),
    );
    if (byTokens[0]) {
      notable.push({
        sessionId: byTokens[0].id,
        title: byTokens[0].title ?? undefined,
        metric: "most_tokens",
        value: byTokens[0].inputTokens + byTokens[0].outputTokens,
      });
    }

    return notable;
  }
}
