/** Feedback collector — gathers user feedback from conversations.
 *
 * Supports explicit (thumbs up/down, rating) and implicit (re-send, edit, abandon) signals.
 */

import type { DatabaseApi } from "../persistence/database.js";

export interface FeedbackEntry {
  id: string;
  sessionId: string;
  messageId?: number;
  type: "explicit" | "implicit";
  signal: "positive" | "negative" | "neutral";
  rating?: number; // 1-5
  comment?: string;
  metadata?: Record<string, unknown>;
  createdAt: number;
}

export class FeedbackCollector {
  private db: DatabaseApi;

  constructor(db: DatabaseApi) {
    this.db = db;
    this.ensureTable();
  }

  private ensureTable(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS feedback (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        message_id INTEGER,
        type TEXT NOT NULL DEFAULT 'explicit',
        signal TEXT NOT NULL DEFAULT 'neutral',
        rating INTEGER,
        comment TEXT,
        metadata TEXT,
        created_at REAL NOT NULL
      );
    `);
    this.db.run("CREATE INDEX IF NOT EXISTS idx_feedback_session ON feedback(session_id)");
    this.db.run("CREATE INDEX IF NOT EXISTS idx_feedback_signal ON feedback(signal)");
  }

  /** Record explicit feedback (thumbs up/down, star rating). */
  record(sessionId: string, feedback: Omit<FeedbackEntry, "id" | "sessionId" | "createdAt">): FeedbackEntry {
    const id = `fb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const now = Date.now();

    this.db.run(
      "INSERT INTO feedback (id, session_id, message_id, type, signal, rating, comment, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [
        id, sessionId,
        feedback.messageId ?? null,
        feedback.type,
        feedback.signal,
        feedback.rating ?? null,
        feedback.comment ?? null,
        feedback.metadata ? JSON.stringify(feedback.metadata) : null,
        now,
      ],
    );

    return { id, sessionId, ...feedback, createdAt: now };
  }

  /** Detect implicit feedback from user behavior. */
  detectImplicit(sessionId: string, event: "re-send" | "edit" | "abandon" | "copy" | "regenerate", metadata?: Record<string, unknown>): FeedbackEntry | null {
    const signalMap: Record<string, FeedbackEntry["signal"]> = {
      "re-send": "negative",
      "edit": "negative",
      "abandon": "negative",
      "copy": "positive",
      "regenerate": "negative",
    };
    return this.record(sessionId, {
      type: "implicit",
      signal: signalMap[event] ?? "neutral",
      metadata: { event, ...metadata },
    });
  }

  /** Get feedback for a session. */
  getSessionFeedback(sessionId: string): FeedbackEntry[] {
    const stmt = this.db.prepare(
      "SELECT id, session_id, message_id, type, signal, rating, comment, metadata, created_at FROM feedback WHERE session_id = ? ORDER BY created_at",
    );
    stmt.bind([sessionId]);

    const results: FeedbackEntry[] = [];
    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      results.push(this.mapRow(row));
    }
    stmt.free();
    return results;
  }

  /** Get aggregate feedback stats. */
  getStats(since?: number): { total: number; positive: number; negative: number; neutral: number; avgRating: number } {
    const sinceClause = since ? `WHERE created_at >= ${since}` : "";
    const stmt = this.db.prepare(
      `SELECT signal, COUNT(*) as cnt, AVG(rating) as avg_rating FROM feedback ${sinceClause} GROUP BY signal`,
    );
    stmt.bind([]);

    let total = 0, positive = 0, negative = 0, neutral = 0, ratingSum = 0, ratingCount = 0;
    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      const cnt = row.cnt as number;
      total += cnt;
      if (row.signal === "positive") positive = cnt;
      else if (row.signal === "negative") negative = cnt;
      else neutral = cnt;
      if (row.avg_rating) {
        ratingSum += (row.avg_rating as number) * cnt;
        ratingCount += cnt;
      }
    }
    stmt.free();

    return { total, positive, negative, neutral, avgRating: ratingCount > 0 ? ratingSum / ratingCount : 0 };
  }

  private mapRow(row: Record<string, unknown>): FeedbackEntry {
    return {
      id: row.id as string,
      sessionId: row.session_id as string,
      messageId: row.message_id as number | undefined,
      type: row.type as FeedbackEntry["type"],
      signal: row.signal as FeedbackEntry["signal"],
      rating: row.rating as number | undefined,
      comment: row.comment as string | undefined,
      metadata: row.metadata ? JSON.parse(row.metadata as string) : undefined,
      createdAt: row.created_at as number,
    };
  }
}
