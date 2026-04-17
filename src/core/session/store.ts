/** Session store — SQLite-backed session and message storage.
 *
 * Ported from Hermes hermes_state.py, using sql.js (WASM) instead of Python sqlite3.
 * Features: FTS5 full-text search, session CRUD, message append, cost tracking.
 */

import initSqlJs from "sql.js";
import type { Database } from "sql.js";
import { SCHEMA_SQL, FUTURE_TABLES_SQL } from "./schema.js";
import type {
  Session,
  Message,
  SessionCreateInput,
  MessageAppendInput,
  SessionEndInput,
  SearchResult,
} from "./types.js";

export class SessionStore {
  private db: Database;
  private dbPath: string | null;

  private constructor(db: Database, dbPath: string | null) {
    this.db = db;
    this.dbPath = dbPath;
  }

  /** Create a new SessionStore. If dbPath is given, data is persisted to disk. */
  static async create(dbPath?: string): Promise<SessionStore> {
    const sqlJs = await initSqlJs();

    let db: Database;
    if (dbPath) {
      // Try loading existing database
      try {
        const fs = await import("node:fs");
        const buffer = fs.readFileSync(dbPath);
        db = new sqlJs.Database(buffer);
      } catch {
        // File doesn't exist, create new
        db = new sqlJs.Database();
      }
    } else {
      db = new sqlJs.Database();
    }

    // Initialize schema
    db.run("PRAGMA journal_mode=WAL;");
    db.exec(SCHEMA_SQL);
    db.exec(FUTURE_TABLES_SQL);

    return new SessionStore(db, dbPath ?? null);
  }

  // ── Persistence ──

  /** Save database to disk (if path was provided). */
  save(): void {
    if (this.dbPath) {
      const fs = require("node:fs");
      const dir = this.dbPath.substring(0, this.dbPath.lastIndexOf("/"));
      if (dir && !fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const data = this.db.export();
      const buffer = Buffer.from(data);
      fs.writeFileSync(this.dbPath, buffer);
    }
  }

  /** Close the database. */
  close(): void {
    this.save();
    this.db.close();
  }

  // ── Session CRUD ──

  createSession(input: SessionCreateInput): { id: string; created: boolean } {
    const now = Date.now() / 1000;
    this.db.run(
      `INSERT OR REPLACE INTO sessions
       (id, source, user_id, model, parent_session_id, agent_id, budget_id,
        title, started_at, message_count, tool_call_count,
        input_tokens, output_tokens)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0)`,
      [
        input.id, input.source, input.userId ?? null, input.model ?? null,
        input.parentSessionId ?? null, input.agentId ?? null, input.budgetId ?? null,
        input.title ?? null, now,
      ],
    );
    this.save();
    return { id: input.id, created: true };
  }

  getSession(sessionId: string): Session | null {
    const stmt = this.db.prepare("SELECT * FROM sessions WHERE id = ?");
    stmt.bind([sessionId]);
    try {
      if (stmt.step()) {
        return this.rowToSession(stmt.getAsObject());
      }
      return null;
    } finally {
      stmt.free();
    }
  }

  listSessions(opts?: { userId?: string; limit?: number; offset?: number }): Session[] {
    const limit = opts?.limit ?? 100;
    const offset = opts?.offset ?? 0;
    let sql = "SELECT * FROM sessions";
    const params: unknown[] = [];
    if (opts?.userId) {
      sql += " WHERE user_id = ?";
      params.push(opts.userId);
    }
    sql += " ORDER BY started_at DESC LIMIT ? OFFSET ?";
    params.push(limit, offset);
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const sessions: Session[] = [];
    try {
      while (stmt.step()) {
        sessions.push(this.rowToSession(stmt.getAsObject()));
      }
    } finally {
      stmt.free();
    }
    return sessions;
  }

  deleteSession(sessionId: string): boolean {
    this.db.run("DELETE FROM messages WHERE session_id = ?", [sessionId]);
    this.db.run("DELETE FROM sessions WHERE id = ?", [sessionId]);
    this.save();
    return true;
  }

  endSession(sessionId: string, input: SessionEndInput): { id: string; updated: boolean } {
    const now = Date.now() / 1000;
    this.db.run(
      `UPDATE sessions SET
       ended_at = ?, end_reason = ?,
       input_tokens = ?, output_tokens = ?,
       cache_read_tokens = ?, cache_write_tokens = ?,
       reasoning_tokens = ?,
       billing_provider = ?, billing_base_url = ?,
       estimated_cost_usd = ?
       WHERE id = ?`,
      [
        now, input.endReason ?? null,
        input.inputTokens ?? 0, input.outputTokens ?? 0,
        input.cacheReadTokens ?? 0, input.cacheWriteTokens ?? 0,
        input.reasoningTokens ?? 0,
        input.billingProvider ?? null, input.billingBaseUrl ?? null,
        input.estimatedCostUsd ?? null,
        sessionId,
      ],
    );
    this.save();
    return { id: sessionId, updated: true };
  }

  // ── Messages ──

  appendMessage(sessionId: string, input: MessageAppendInput): { messageId: number; created: boolean } {
    const now = Date.now() / 1000;
    this.db.run(
      `INSERT INTO messages
       (session_id, role, content, tool_call_id, tool_calls, tool_name,
        timestamp, token_count, finish_reason, reasoning)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sessionId, input.role, input.content ?? null, input.toolCallId ?? null,
        input.toolCalls ?? null, input.toolName ?? null, now,
        input.tokenCount ?? null, input.finishReason ?? null, input.reasoning ?? null,
      ],
    );

    // Get the last inserted row ID
    const result = this.db.exec("SELECT last_insert_rowid() as id");
    const messageId = result[0]?.values[0]?.[0] as number ?? 0;

    this.db.run(
      "UPDATE sessions SET message_count = message_count + 1 WHERE id = ?",
      [sessionId],
    );
    this.save();
    return { messageId, created: true };
  }

  getMessages(sessionId: string, limit = 100, offset = 0): Message[] {
    const stmt = this.db.prepare(
      "SELECT * FROM messages WHERE session_id = ? ORDER BY timestamp ASC LIMIT ? OFFSET ?",
    );
    stmt.bind([sessionId, limit, offset]);
    const messages: Message[] = [];
    try {
      while (stmt.step()) {
        messages.push(this.rowToMessage(stmt.getAsObject()));
      }
    } finally {
      stmt.free();
    }
    return messages;
  }

  // ── Search ──

  search(query: string, limit = 20): { results: SearchResult[]; total: number } {
    if (!query.trim()) return { results: [], total: 0 };

    try {
      const stmt = this.db.prepare(
        `SELECT session_id, id as message_id, role, content, timestamp
         FROM messages
         WHERE content LIKE ?
         ORDER BY timestamp DESC
         LIMIT ?`,
      );
      stmt.bind([`%${query}%`, limit]);

      const results: SearchResult[] = [];
      try {
        while (stmt.step()) {
          const row = stmt.getAsObject();
          results.push({
            sessionId: row.session_id as string,
            messageId: row.message_id as number,
            role: row.role as string,
            contentSnippet: ((row.content as string) ?? "").slice(0, 200),
            timestamp: row.timestamp as number,
          })
        }
      } finally {
        stmt.free();
      }
      return { results, total: results.length };
    } catch {
      return { results: [], total: 0 };
    }
  }

  // ── Helpers ──

  private rowToSession(row: Record<string, unknown>): Session {
    return {
      id: row.id as string,
      source: row.source as string,
      userId: (row.user_id as string) ?? null,
      model: (row.model as string) ?? null,
      parentSessionId: (row.parent_session_id as string) ?? null,
      agentId: (row.agent_id as string) ?? null,
      budgetId: (row.budget_id as string) ?? null,
      approvalRequired: Boolean(row.approval_required),
      title: (row.title as string) ?? null,
      startedAt: row.started_at as number,
      endedAt: (row.ended_at as number) ?? null,
      endReason: (row.end_reason as string) ?? null,
      messageCount: (row.message_count as number) ?? 0,
      toolCallCount: (row.tool_call_count as number) ?? 0,
      inputTokens: (row.input_tokens as number) ?? 0,
      outputTokens: (row.output_tokens as number) ?? 0,
      cacheReadTokens: (row.cache_read_tokens as number) ?? 0,
      cacheWriteTokens: (row.cache_write_tokens as number) ?? 0,
      reasoningTokens: (row.reasoning_tokens as number) ?? 0,
      billingProvider: (row.billing_provider as string) ?? null,
      billingBaseUrl: (row.billing_base_url as string) ?? null,
      estimatedCostUsd: (row.estimated_cost_usd as number) ?? null,
    };
  }

  private rowToMessage(row: Record<string, unknown>): Message {
    return {
      id: row.id as number,
      sessionId: row.session_id as string,
      role: row.role as string,
      content: (row.content as string) ?? null,
      toolCallId: (row.tool_call_id as string) ?? null,
      toolCalls: (row.tool_calls as string) ?? null,
      toolName: (row.tool_name as string) ?? null,
      timestamp: row.timestamp as number,
      tokenCount: (row.token_count as number) ?? null,
      finishReason: (row.finish_reason as string) ?? null,
      reasoning: (row.reasoning as string) ?? null,
    };
  }
}
