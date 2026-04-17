/** FTS5 full-text search — fast message search with ranking and highlighting.
 *
 * Uses SQLite FTS5 virtual table synced via triggers.
 * Falls back to LIKE queries if FTS5 is not available.
 */

import type { DatabaseApi } from "../persistence/database.js";

export interface SearchOptions {
  /** Maximum results (default 20) */
  limit?: number;
  /** Offset for pagination */
  offset?: number;
  /** Filter by session ID */
  sessionId?: string;
  /** Filter by role */
  role?: string;
  /** Include surrounding context messages (default 0) */
  contextWindow?: number;
}

export interface SearchResult {
  messageId: number;
  sessionId: string;
  role: string;
  content: string;
  timestamp: number;
  rank: number;
  snippet: string;
}

export class SessionSearch {
  private db: DatabaseApi;

  constructor(db: DatabaseApi) {
    this.db = db;
  }

  /** Full-text search using FTS5. */
  search(query: string, options?: SearchOptions): SearchResult[] {
    const limit = options?.limit ?? 20;
    const offset = options?.offset ?? 0;
    const safeQuery = this.sanitizeQuery(query);

    let sql: string;
    let params: unknown[];

    if (options?.sessionId) {
      sql = `
        SELECT m.rowid as messageId, m.session_id, m.role, m.content, m.timestamp,
               f.rank,
               snippet(messages_fts, '<mark>', '</mark>', '...', 1, 64) as snippet
        FROM messages_fts f
        JOIN messages m ON m.rowid = f.rowid
        WHERE messages_fts MATCH ? AND m.session_id = ?
        ORDER BY f.rank
        LIMIT ? OFFSET ?
      `;
      params = [safeQuery, options.sessionId, limit, offset];
    } else {
      sql = `
        SELECT m.rowid as messageId, m.session_id, m.role, m.content, m.timestamp,
               f.rank,
               snippet(messages_fts, '<mark>', '</mark>', '...', 1, 64) as snippet
        FROM messages_fts f
        JOIN messages m ON m.rowid = f.rowid
        WHERE messages_fts MATCH ?
        ORDER BY f.rank
        LIMIT ? OFFSET ?
      `;
      params = [safeQuery, limit, offset];
    }

    try {
      return this.runSearchQuery(sql, params);
    } catch {
      return this.likeFallback(query, options);
    }
  }

  /** Search with surrounding context messages. */
  searchWithContext(query: string, contextWindow: number = 2): Array<SearchResult & { context?: SearchResult[] }> {
    const results = this.search(query);
    return results.map((result) => {
      const context = this.getSurroundingMessages(result.messageId, contextWindow);
      return { ...result, context };
    });
  }

  /** Get messages surrounding a specific message rowid. */
  private getSurroundingMessages(rowid: number, window: number): SearchResult[] {
    const stmt = this.db.prepare(`
      SELECT rowid as messageId, session_id, role, content, timestamp, 0 as rank, '' as snippet
      FROM messages
      WHERE session_id = (SELECT session_id FROM messages WHERE rowid = ?)
        AND rowid BETWEEN ? AND ?
      ORDER BY rowid
      LIMIT ?
    `);
    stmt.bind([rowid, rowid - window, rowid + window, window * 2 + 1]);

    const results: SearchResult[] = [];
    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      results.push({
        messageId: row.messageId as number,
        sessionId: row.session_id as string,
        role: row.role as string,
        content: row.content as string,
        timestamp: row.timestamp as number,
        rank: 0,
        snippet: "",
      });
    }
    stmt.free();
    return results;
  }

  /** Run a parameterized search query using prepare/bind. */
  private runSearchQuery(sql: string, params: unknown[]): SearchResult[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);

    const results: SearchResult[] = [];
    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      results.push({
        messageId: row.messageId as number,
        sessionId: row.session_id as string,
        role: row.role as string,
        content: row.content as string,
        timestamp: row.timestamp as number,
        rank: row.rank as number,
        snippet: (row.snippet as string) ?? "",
      });
    }
    stmt.free();
    return results;
  }

  /** Fallback search using LIKE. */
  private likeFallback(query: string, options?: SearchOptions): SearchResult[] {
    const limit = options?.limit ?? 20;
    const pattern = `%${query}%`;

    let sql: string;
    let params: unknown[];

    if (options?.sessionId) {
      sql = `
        SELECT rowid as messageId, session_id, role, content, timestamp, 0 as rank, '' as snippet
        FROM messages
        WHERE content LIKE ? AND session_id = ?
        ORDER BY timestamp DESC
        LIMIT ?
      `;
      params = [pattern, options.sessionId, limit];
    } else {
      sql = `
        SELECT rowid as messageId, session_id, role, content, timestamp, 0 as rank, '' as snippet
        FROM messages
        WHERE content LIKE ?
        ORDER BY timestamp DESC
        LIMIT ?
      `;
      params = [pattern, limit];
    }

    return this.runSearchQuery(sql, params);
  }

  /** Sanitize a user query for FTS5 MATCH. */
  private sanitizeQuery(query: string): string {
    let safe = query.replace(/[{}()*+"|:^~]/g, " ");
    const words = safe.split(/\s+/).filter((w) => w.length > 0);
    if (words.length === 0) return '""';
    return words.map((w) => `"${w}"`).join(" ");
  }

  /** Count total matching messages for a query. */
  count(query: string): number {
    const safeQuery = this.sanitizeQuery(query);
    try {
      const stmt = this.db.prepare("SELECT count(*) as cnt FROM messages_fts WHERE messages_fts MATCH ?");
      stmt.bind([safeQuery]);
      if (stmt.step()) {
        const row = stmt.getAsObject() as Record<string, unknown>;
        stmt.free();
        return row.cnt as number;
      }
      stmt.free();
    } catch {
      // Fallback
    }
    return 0;
  }
}
