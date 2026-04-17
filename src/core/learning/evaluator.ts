/** Conversation quality evaluator — scores sessions for learning feedback.
 *
 * Evaluates sessions based on: completion rate, tool efficiency, user satisfaction signals,
 * response quality, and cost effectiveness.
 */

import type { DatabaseApi } from "../persistence/database.js";

export interface QualityScore {
  sessionId: string;
  overall: number;       // 0-1
  completion: number;     // 0-1 (did the session reach a natural end?)
  efficiency: number;     // 0-1 (tool calls vs turns ratio)
  satisfaction: number;   // 0-1 (based on feedback signals)
  costEfficiency: number; // 0-1 (tokens per successful outcome)
  issues: string[];
  evaluatedAt: number;
}

export class QualityEvaluator {
  private db: DatabaseApi;

  constructor(db: DatabaseApi) {
    this.db = db;
    this.ensureTable();
  }

  private ensureTable(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS quality_scores (
        session_id TEXT PRIMARY KEY,
        overall REAL NOT NULL,
        completion REAL NOT NULL,
        efficiency REAL NOT NULL,
        satisfaction REAL NOT NULL,
        cost_efficiency REAL NOT NULL,
        issues TEXT,
        evaluated_at REAL NOT NULL
      );
    `);
  }

  /** Evaluate a session's quality. */
  evaluate(session: {
    id: string;
    messageCount: number;
    toolCallCount: number;
    endReason?: string;
    inputTokens: number;
    outputTokens: number;
    hasPositiveFeedback?: boolean;
    hasNegativeFeedback?: boolean;
  }): QualityScore {
    const issues: string[] = [];

    // Completion: did it end naturally?
    let completion = 0.5;
    if (session.endReason === "stop" || session.endReason === "natural") {
      completion = 1.0;
    } else if (session.endReason === "max_turns") {
      completion = 0.3;
      issues.push("Reached max turns");
    } else if (session.endReason === "error") {
      completion = 0.1;
      issues.push("Ended with error");
    } else if (!session.endReason) {
      completion = 0.4; // Still active
    }

    // Efficiency: reasonable tool usage per turn
    let efficiency = 0.5;
    if (session.messageCount > 0) {
      const toolRatio = session.toolCallCount / session.messageCount;
      if (toolRatio <= 0.3) efficiency = 0.9;      // Efficient
      else if (toolRatio <= 0.6) efficiency = 0.7;   // Moderate
      else if (toolRatio <= 1.0) efficiency = 0.5;   // Heavy
      else { efficiency = 0.3; issues.push("Excessive tool usage"); }
    }

    // Satisfaction: based on feedback
    let satisfaction = 0.5; // Neutral
    if (session.hasPositiveFeedback) satisfaction = 0.9;
    if (session.hasNegativeFeedback) {
      satisfaction = 0.2;
      issues.push("Negative user feedback");
    }

    // Cost efficiency: tokens per message
    let costEfficiency = 0.7;
    const totalTokens = session.inputTokens + session.outputTokens;
    if (session.messageCount > 0) {
      const tokensPerMsg = totalTokens / session.messageCount;
      if (tokensPerMsg < 500) costEfficiency = 0.9;
      else if (tokensPerMsg < 2000) costEfficiency = 0.7;
      else if (tokensPerMsg < 5000) costEfficiency = 0.5;
      else { costEfficiency = 0.3; issues.push("High token usage per message"); }
    }

    // Overall weighted score
    const overall = (
      completion * 0.3 +
      efficiency * 0.2 +
      satisfaction * 0.3 +
      costEfficiency * 0.2
    );

    const score: QualityScore = {
      sessionId: session.id,
      overall,
      completion,
      efficiency,
      satisfaction,
      costEfficiency,
      issues,
      evaluatedAt: Date.now(),
    };

    this.saveScore(score);
    return score;
  }

  /** Get quality score for a session. */
  getScore(sessionId: string): QualityScore | null {
    const stmt = this.db.prepare(
      "SELECT session_id, overall, completion, efficiency, satisfaction, cost_efficiency, issues, evaluated_at FROM quality_scores WHERE session_id = ?",
    );
    stmt.bind([sessionId]);

    if (!stmt.step()) {
      stmt.free();
      return null;
    }

    const row = stmt.getAsObject() as Record<string, unknown>;
    stmt.free();

    return {
      sessionId: row.session_id as string,
      overall: row.overall as number,
      completion: row.completion as number,
      efficiency: row.efficiency as number,
      satisfaction: row.satisfaction as number,
      costEfficiency: row.cost_efficiency as number,
      issues: row.issues ? JSON.parse(row.issues as string) : [],
      evaluatedAt: row.evaluated_at as number,
    };
  }

  /** Get sessions that need improvement (low scores). */
  getLowQualitySessions(threshold: number = 0.4, limit: number = 20): QualityScore[] {
    const stmt = this.db.prepare(
      "SELECT session_id, overall, completion, efficiency, satisfaction, cost_efficiency, issues, evaluated_at FROM quality_scores WHERE overall < ? ORDER BY overall ASC LIMIT ?",
    );
    stmt.bind([threshold, limit]);

    const results: QualityScore[] = [];
    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      results.push({
        sessionId: row.session_id as string,
        overall: row.overall as number,
        completion: row.completion as number,
        efficiency: row.efficiency as number,
        satisfaction: row.satisfaction as number,
        costEfficiency: row.cost_efficiency as number,
        issues: row.issues ? JSON.parse(row.issues as string) : [],
        evaluatedAt: row.evaluated_at as number,
      });
    }
    stmt.free();
    return results;
  }

  private saveScore(score: QualityScore): void {
    this.db.run(
      "INSERT OR REPLACE INTO quality_scores (session_id, overall, completion, efficiency, satisfaction, cost_efficiency, issues, evaluated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [
        score.sessionId, score.overall, score.completion, score.efficiency,
        score.satisfaction, score.costEfficiency,
        JSON.stringify(score.issues), score.evaluatedAt,
      ],
    );
  }
}
