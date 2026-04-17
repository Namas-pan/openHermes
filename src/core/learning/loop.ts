/** Self-learning loop — orchestrates the complete learning cycle.
 *
 * Combines feedback collection, quality evaluation, and knowledge extraction
 * into a single periodic learning process.
 */

import type { DatabaseApi } from "../persistence/database.js";
import type { LearningConfig } from "../../config/types.js";
import { FeedbackCollector } from "./feedback.js";
import { KnowledgeExtractor } from "./knowledge.js";
import { QualityEvaluator } from "./evaluator.js";

export interface LearningReport {
  sessionsAnalyzed: number;
  knowledgeExtracted: number;
  lowQualityCount: number;
  topIssues: string[];
  feedbackSummary: { total: number; positive: number; negative: number };
}

export class LearningLoop {
  readonly feedback: FeedbackCollector;
  readonly knowledge: KnowledgeExtractor;
  readonly evaluator: QualityEvaluator;
  private db: DatabaseApi;
  private config: { autoInject: boolean; minConfidence: number; maxKnowledge: number };

  constructor(db: DatabaseApi, config?: LearningConfig) {
    this.db = db;
    this.config = {
      autoInject: config?.autoInject ?? true,
      minConfidence: config?.minConfidence ?? 0.6,
      maxKnowledge: config?.maxKnowledge ?? 15,
    };
    this.feedback = new FeedbackCollector(db);
    this.knowledge = new KnowledgeExtractor(db);
    this.evaluator = new QualityEvaluator(db);
  }

  /** Run a full learning cycle over recent sessions. */
  runCycle(sessions: Array<{
    id: string;
    messageCount: number;
    toolCallCount: number;
    endReason?: string;
    inputTokens: number;
    outputTokens: number;
    messages: Array<{ role: string; content: string; toolCalls?: any[] }>;
  }>): LearningReport {
    let knowledgeExtracted = 0;
    let lowQualityCount = 0;
    const allIssues: string[] = [];

    for (const session of sessions) {
      // 1. Get feedback for this session
      const feedback = this.feedback.getSessionFeedback(session.id);
      const hasPositive = feedback.some(f => f.signal === "positive");
      const hasNegative = feedback.some(f => f.signal === "negative");

      // 2. Evaluate quality
      const score = this.evaluator.evaluate({
        ...session,
        hasPositiveFeedback: hasPositive,
        hasNegativeFeedback: hasNegative,
      });

      if (score.overall < 0.5) lowQualityCount++;
      allIssues.push(...score.issues);

      // 3. Extract knowledge (especially from low-quality sessions)
      const entries = this.knowledge.extractFromSession(session.id, session.messages);
      knowledgeExtracted += entries.length;

      // 4. For low-quality sessions, store correction knowledge
      if (score.overall < 0.4 && score.issues.length > 0) {
        for (const issue of score.issues) {
          this.knowledge.upsert(
            "correction", "quality",
            `Issue detected: ${issue} in session ${session.id}`,
            0.6,
            session.id,
          );
        }
      }
    }

    // Get aggregate feedback stats
    const feedbackStats = this.feedback.getStats();

    // Top issues
    const issueCounts = new Map<string, number>();
    for (const issue of allIssues) {
      issueCounts.set(issue, (issueCounts.get(issue) ?? 0) + 1);
    }
    const topIssues = Array.from(issueCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([issue]) => issue);

    return {
      sessionsAnalyzed: sessions.length,
      knowledgeExtracted,
      lowQualityCount,
      topIssues,
      feedbackSummary: {
        total: feedbackStats.total,
        positive: feedbackStats.positive,
        negative: feedbackStats.negative,
      },
    };
  }

  /** Get a learning-injected system prompt section. */
  getLearningPromptSection(): string {
    if (!this.config.autoInject) return "";
    return this.knowledge.buildPromptSection(this.config.minConfidence, this.config.maxKnowledge);
  }

  /** Get overall learning stats. */
  getStats(): { totalKnowledge: number; totalFeedback: number; avgQuality: number } {
    // Count knowledge entries
    const knStmt = this.db.prepare("SELECT COUNT(*) as cnt FROM extracted_knowledge");
    let totalKnowledge = 0;
    if (knStmt.step()) {
      totalKnowledge = (knStmt.getAsObject() as Record<string, unknown>).cnt as number;
    }
    knStmt.free();

    // Count feedback
    const fbStats = this.feedback.getStats();

    // Average quality
    const qsStmt = this.db.prepare("SELECT AVG(overall) as avg FROM quality_scores");
    let avgQuality = 0;
    if (qsStmt.step()) {
      const avg = (qsStmt.getAsObject() as Record<string, unknown>).avg;
      avgQuality = avg ? Number(avg) : 0;
    }
    qsStmt.free();

    return { totalKnowledge, totalFeedback: fbStats.total, avgQuality };
  }
}
