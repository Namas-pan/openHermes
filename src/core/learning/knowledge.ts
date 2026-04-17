/** Knowledge extractor — extracts and categorizes learnings from conversations.
 *
 * Analyzes sessions to derive actionable knowledge: tool usage patterns,
 * failure patterns, user preferences, common workflows.
 */

import type { DatabaseApi } from "../persistence/database.js";

export interface KnowledgeEntry {
  id: string;
  category: "tool-pattern" | "failure-pattern" | "user-preference" | "workflow" | "correction";
  domain: string;
  content: string;
  confidence: number;
  sourceSessionId: string;
  occurrenceCount: number;
  lastSeen: number;
  createdAt: number;
}

export class KnowledgeExtractor {
  private db: DatabaseApi;

  constructor(db: DatabaseApi) {
    this.db = db;
    this.ensureTable();
  }

  private ensureTable(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS extracted_knowledge (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        domain TEXT NOT NULL,
        content TEXT NOT NULL,
        confidence REAL DEFAULT 0.5,
        source_session_id TEXT,
        occurrence_count INTEGER DEFAULT 1,
        last_seen REAL NOT NULL,
        created_at REAL NOT NULL,
        UNIQUE(category, domain, content)
      );
    `);
    this.db.run("CREATE INDEX IF NOT EXISTS idx_knowledge_category ON extracted_knowledge(category)");
    this.db.run("CREATE INDEX IF NOT EXISTS idx_knowledge_domain ON extracted_knowledge(domain)");
  }

  /** Extract knowledge from a completed session's messages. */
  extractFromSession(sessionId: string, messages: Array<{ role: string; content: string; toolCalls?: any[] }>): KnowledgeEntry[] {
    const entries: KnowledgeEntry[] = [];

    // 1. Extract tool usage patterns
    const toolUsage = this.analyzeToolUsage(messages);
    for (const [tool, count] of Object.entries(toolUsage)) {
      if (count >= 2) {
        entries.push(this.upsert(
          "tool-pattern", tool,
          `Tool "${tool}" used ${count} times in session ${sessionId}`,
          0.6 + Math.min(count * 0.1, 0.3),
          sessionId,
        ));
      }
    }

    // 2. Extract failure patterns (error messages)
    const failures = messages.filter(m => m.role === "assistant" && this.looksLikeError(m.content));
    if (failures.length > 0) {
      for (const fail of failures) {
        const pattern = this.summarizeError(fail.content);
        entries.push(this.upsert(
          "failure-pattern", "error-recovery",
          pattern,
          0.5,
          sessionId,
        ));
      }
    }

    // 3. Extract user preferences (preference keywords)
    const prefMsgs = messages.filter(m =>
      m.role === "user" && (
        m.content.match(/(?:prefer|我喜欢|我希望|always|never|don't|不要|用.*不要)/i)
      )
    );
    for (const msg of prefMsgs) {
      const pref = this.summarizePreference(msg.content);
      if (pref) {
        entries.push(this.upsert(
          "user-preference", "general",
          pref,
          0.7,
          sessionId,
        ));
      }
    }

    // 4. Extract workflow patterns (sequences of tool calls)
    const workflow = this.extractWorkflow(messages);
    if (workflow) {
      entries.push(this.upsert(
        "workflow", "common-tasks",
        workflow,
        0.6,
        sessionId,
      ));
    }

    return entries;
  }

  /** List all knowledge entries with optional category filter. */
  list(category?: KnowledgeEntry["category"], limit: number = 50): KnowledgeEntry[] {
    if (category) return this.getByCategory(category);
    const stmt = this.db.prepare(
      "SELECT id, category, domain, content, confidence, source_session_id, occurrence_count, last_seen, created_at FROM extracted_knowledge ORDER BY confidence DESC LIMIT ?",
    );
    stmt.bind([limit]);
    const results: KnowledgeEntry[] = [];
    while (stmt.step()) {
      results.push(this.mapRow(stmt.getAsObject() as Record<string, unknown>));
    }
    stmt.free();
    return results;
  }

  /** Delete a knowledge entry by ID. */
  delete(id: string): boolean {
    this.db.run("DELETE FROM extracted_knowledge WHERE id = ?", [id]);
    return true;
  }

  /** Get all knowledge in a category. */
  getByCategory(category: KnowledgeEntry["category"]): KnowledgeEntry[] {
    const stmt = this.db.prepare(
      "SELECT id, category, domain, content, confidence, source_session_id, occurrence_count, last_seen, created_at FROM extracted_knowledge WHERE category = ? ORDER BY confidence DESC",
    );
    stmt.bind([category]);

    const results: KnowledgeEntry[] = [];
    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      results.push(this.mapRow(row));
    }
    stmt.free();
    return results;
  }

  /** Search knowledge by content. */
  search(query: string, limit: number = 20): KnowledgeEntry[] {
    const pattern = `%${query}%`;
    const stmt = this.db.prepare(
      "SELECT id, category, domain, content, confidence, source_session_id, occurrence_count, last_seen, created_at FROM extracted_knowledge WHERE content LIKE ? ORDER BY confidence DESC LIMIT ?",
    );
    stmt.bind([pattern, limit]);

    const results: KnowledgeEntry[] = [];
    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      results.push(this.mapRow(row));
    }
    stmt.free();
    return results;
  }

  /** Build a prompt section from high-confidence knowledge. */
  buildPromptSection(minConfidence: number = 0.7, limit: number = 10): string {
    const stmt = this.db.prepare(
      "SELECT category, content, confidence FROM extracted_knowledge WHERE confidence >= ? ORDER BY confidence DESC LIMIT ?",
    );
    stmt.bind([minConfidence, limit]);

    const lines: string[] = ["## Learned Knowledge"];
    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      lines.push(`- [${row.category}] ${row.content} (confidence: ${(row.confidence as number).toFixed(2)})`);
    }
    stmt.free();

    return lines.length > 1 ? lines.join("\n") : "";
  }

  upsert(category: KnowledgeEntry["category"], domain: string, content: string, confidence: number, sourceSessionId: string): KnowledgeEntry {
    const now = Date.now();

    // Try to find existing entry
    const stmt = this.db.prepare(
      "SELECT id, occurrence_count FROM extracted_knowledge WHERE category = ? AND domain = ? AND content = ?",
    );
    stmt.bind([category, domain, content]);

    if (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      const id = row.id as string;
      const count = (row.occurrence_count as number) + 1;
      stmt.free();

      // Update existing: increase count, bump confidence
      const newConfidence = Math.min(0.99, confidence + 0.05 * count);
      this.db.run(
        "UPDATE extracted_knowledge SET occurrence_count = ?, confidence = ?, last_seen = ?, source_session_id = ? WHERE id = ?",
        [count, newConfidence, now, sourceSessionId, id],
      );

      return { id, category, domain, content, confidence: newConfidence, sourceSessionId, occurrenceCount: count, lastSeen: now, createdAt: now };
    }
    stmt.free();

    // Insert new
    const id = `kn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    this.db.run(
      "INSERT INTO extracted_knowledge (id, category, domain, content, confidence, source_session_id, occurrence_count, last_seen, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)",
      [id, category, domain, content, confidence, sourceSessionId, now, now],
    );

    return { id, category, domain, content, confidence, sourceSessionId, occurrenceCount: 1, lastSeen: now, createdAt: now };
  }

  private analyzeToolUsage(messages: Array<{ role: string; content: string; toolCalls?: any[] }>): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const msg of messages) {
      const tools = msg.toolCalls ?? [];
      for (const tc of tools) {
        const name = tc.function?.name ?? tc.name ?? "unknown";
        counts[name] = (counts[name] ?? 0) + 1;
      }
    }
    return counts;
  }

  private looksLikeError(content: string): boolean {
    if (!content) return false;
    const errorPatterns = /error|failed|exception|timeout|cannot|unable|抱歉|失败|错误|无法/i;
    return errorPatterns.test(content);
  }

  private summarizeError(content: string): string {
    const firstLine = content.split("\n")[0]?.slice(0, 200) ?? content.slice(0, 200);
    return `Error pattern: ${firstLine}`;
  }

  private summarizePreference(content: string): string | null {
    const match = content.match(/(?:prefer|喜欢|希望|always|never)\s+(.{10,100})/i);
    return match?.[1]?.trim() ?? null;
  }

  private extractWorkflow(messages: Array<{ role: string; content: string; toolCalls?: any[] }>): string | null {
    const toolSequence: string[] = [];
    for (const msg of messages) {
      const tools = msg.toolCalls ?? [];
      for (const tc of tools) {
        const name = tc.function?.name ?? tc.name;
        if (name) toolSequence.push(name);
      }
    }
    if (toolSequence.length < 3) return null;
    return `Workflow: ${toolSequence.join(" → ")}`;
  }

  private mapRow(row: Record<string, unknown>): KnowledgeEntry {
    return {
      id: row.id as string,
      category: row.category as KnowledgeEntry["category"],
      domain: row.domain as string,
      content: row.content as string,
      confidence: row.confidence as number,
      sourceSessionId: row.source_session_id as string,
      occurrenceCount: row.occurrence_count as number,
      lastSeen: row.last_seen as number,
      createdAt: row.created_at as number,
    };
  }
}
