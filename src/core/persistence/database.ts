/** Unified database manager — singleton sql.js wrapper with version migration.
 *
 * All services (SessionStore, BudgetStore, AuditStore, etc.) share one Database instance.
 * If no dbPath is given, everything stays in memory (useful for tests).
 */

import initSqlJs from "sql.js";
import type { Database as SqlJsDatabase } from "sql.js";

export type DatabaseApi = SqlJsDatabase;

export class DatabaseManager {
  private db: SqlJsDatabase | null = null;
  private dbPath: string | null = null;
  private static instance: DatabaseManager | null = null;

  private constructor() {}

  /** Get or create the singleton instance. */
  static getInstance(): DatabaseManager {
    if (!DatabaseManager.instance) {
      DatabaseManager.instance = new DatabaseManager();
    }
    return DatabaseManager.instance;
  }

  /** Reset singleton (for tests). */
  static resetInstance(): void {
    if (DatabaseManager.instance?.db) {
      DatabaseManager.instance.db.close();
    }
    DatabaseManager.instance = null;
  }

  /** Initialize the database. Safe to call multiple times. */
  async init(dbPath?: string): Promise<void> {
    if (this.db) return;

    this.dbPath = dbPath ?? null;
    const sqlJs = await initSqlJs();

    if (this.dbPath) {
      try {
        const fs = await import("node:fs");
        const buffer = fs.readFileSync(this.dbPath);
        this.db = new sqlJs.Database(buffer);
      } catch {
        this.db = new sqlJs.Database();
      }
    } else {
      this.db = new sqlJs.Database();
    }

    this.db.run("PRAGMA journal_mode=WAL;");
    this.applyAllMigrations();
  }

  /** Get the raw sql.js Database. Throws if not initialized. */
  getDb(): SqlJsDatabase {
    if (!this.db) throw new Error("DatabaseManager not initialized. Call init() first.");
    return this.db;
  }

  /** Save to disk (if path was provided). */
  save(): void {
    if (this.dbPath && this.db) {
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
    if (this.db) {
      this.save();
      this.db.close();
      this.db = null;
    }
  }

  /** Run a function inside a transaction. */
  transaction<T>(fn: () => T): T {
    const db = this.getDb();
    db.run("BEGIN TRANSACTION;");
    try {
      const result = fn();
      db.run("COMMIT;");
      this.save();
      return result;
    } catch (err) {
      db.run("ROLLBACK;");
      throw err;
    }
  }

  /** Check if a table exists. */
  tableExists(name: string): boolean {
    const db = this.getDb();
    const stmt = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?");
    stmt.bind([name]);
    const exists = stmt.step();
    stmt.free();
    return exists;
  }

  /** Get the current schema version. */
  getVersion(): number {
    const db = this.getDb();
    // Ensure version table exists
    db.run(`
      CREATE TABLE IF NOT EXISTS schema_version (
        version INTEGER PRIMARY KEY,
        applied_at REAL NOT NULL
      );
    `);

    const stmt = db.prepare("SELECT MAX(version) as v FROM schema_version");
    let version = 0;
    if (stmt.step()) {
      const v = stmt.getAsObject()["v"];
      version = v ? Number(v) : 0;
    }
    stmt.free();
    return version;
  }

  /** Apply all migrations directly (for fresh databases). */
  private applyAllMigrations(): void {
    const db = this.getDb();

    // Ensure version table
    db.run(`
      CREATE TABLE IF NOT EXISTS schema_version (
        version INTEGER PRIMARY KEY,
        applied_at REAL NOT NULL
      );
    `);

    // Apply V1 (split FTS5)
    const v1 = this.splitFts5(SCHEMA_V1);
    db.exec(v1.mainSql); // db.exec handles multi-line triggers correctly
    try { if (v1.fts5Sql) this.execStatements(v1.fts5Sql); } catch { /* FTS5 not available */ }

    // Apply V2 (split FTS5)
    const v2 = this.splitFts5(SCHEMA_V2);
    db.exec(v2.mainSql);
    try { if (v2.fts5Sql) this.execStatements(v2.fts5Sql); } catch { /* FTS5 not available */ }

    // Apply V3
    db.exec(SCHEMA_V3);

    // Apply V4
    db.exec(SCHEMA_V4);

    // Record versions
    db.run("INSERT OR REPLACE INTO schema_version (version, applied_at) VALUES (?, ?)", [1, Date.now()]);
    db.run("INSERT OR REPLACE INTO schema_version (version, applied_at) VALUES (?, ?)", [2, Date.now()]);
    db.run("INSERT OR REPLACE INTO schema_version (version, applied_at) VALUES (?, ?)", [3, Date.now()]);
    db.run("INSERT OR REPLACE INTO schema_version (version, applied_at) VALUES (?, ?)", [4, Date.now()]);

    this.save();
  }

  /** Execute SQL statements one by one (avoids transaction issues with RAISE). */
  private execStatements(sql: string): void {
    const db = this.getDb();
    // Split by semicolons and run each statement individually
    const statements = sql.split(";").map((s) => s.trim()).filter((s) => s.length > 0);
    for (const stmt of statements) {
      try {
        db.run(stmt);
      } catch (err) {
        // Some statements may fail if objects already exist
        const msg = (err as Error).message;
        if (!msg.includes("already exists")) {
          throw err;
        }
      }
    }
  }

  /** Incremental migration — apply only pending versions. For future use when adding V3+. */
  runPendingMigrations(): void {
    const currentVersion = this.getVersion();

    if (currentVersion < 1) {
      this.applyMigration(1, SCHEMA_V1);
    }
    if (currentVersion < 2) {
      this.applyMigration(2, SCHEMA_V2);
    }

    if (currentVersion < 3) {
      this.applyMigration(3, SCHEMA_V3);
    }

    if (currentVersion < 4) {
      this.applyMigration(4, SCHEMA_V4);
    }
  }

  private applyMigration(version: number, sql: string): void {
    const db = this.getDb();
    // Split on FTS5-specific sections and apply non-FTS5 parts first
    const { mainSql, fts5Sql } = this.splitFts5(sql);
    db.exec(mainSql);
    // FTS5 may not be available in sql.js (WASM), apply with try/catch
    if (fts5Sql) {
      try {
        db.exec(fts5Sql);
      } catch {
        // FTS5 not available (e.g. sql.js WASM build without FTS5)
        // Search will fall back to LIKE queries
      }
    }
    db.run("INSERT INTO schema_version (version, applied_at) VALUES (?, ?)", [
      version,
      Date.now(),
    ]);
    this.save();
  }

  /** Split SQL into non-FTS5 and FTS5 parts. */
  private splitFts5(sql: string): { mainSql: string; fts5Sql: string | null } {
    const lines = sql.split("\n");
    const mainLines: string[] = [];
    const fts5Lines: string[] = [];
    let inFts5 = false;
    let beginDepth = 0;

    for (const line of lines) {
      const trimmed = line.trim();

      if (!inFts5 && (
          /CREATE\s+VIRTUAL\s+TABLE.*fts5/i.test(line) ||
          /CREATE\s+TRIGGER.*fts/i.test(line))) {
        inFts5 = true;
      }

      if (inFts5) {
        fts5Lines.push(line);
        // Track BEGIN/END nesting for triggers
        if (/\bBEGIN\b/i.test(trimmed)) beginDepth++;
        if (/\bEND\b/i.test(trimmed)) beginDepth = Math.max(0, beginDepth - 1);
        // Statement ends at ; only when not inside a BEGIN...END block
        if (beginDepth === 0 && trimmed.endsWith(";")) {
          inFts5 = false;
        }
      } else {
        mainLines.push(line);
      }
    }

    return {
      mainSql: mainLines.join("\n"),
      fts5Sql: fts5Lines.length > 0 ? fts5Lines.join("\n") : null,
    };
  }
}

/** Schema version 1 — base tables (sessions, messages, indexes). */
const SCHEMA_V1 = `
-- Sessions
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    user_id TEXT,
    model TEXT,
    parent_session_id TEXT,
    agent_id TEXT,
    budget_id TEXT,
    approval_required INTEGER DEFAULT 0,
    title TEXT,
    started_at REAL NOT NULL,
    ended_at REAL,
    end_reason TEXT,
    message_count INTEGER DEFAULT 0,
    tool_call_count INTEGER DEFAULT 0,
    input_tokens INTEGER DEFAULT 0,
    output_tokens INTEGER DEFAULT 0,
    cache_read_tokens INTEGER DEFAULT 0,
    cache_write_tokens INTEGER DEFAULT 0,
    reasoning_tokens INTEGER DEFAULT 0,
    billing_provider TEXT,
    billing_base_url TEXT,
    estimated_cost_usd REAL
);

-- Messages
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT,
    tool_call_id TEXT,
    tool_calls TEXT,
    tool_name TEXT,
    timestamp REAL NOT NULL,
    token_count INTEGER,
    finish_reason TEXT,
    reasoning TEXT,
    FOREIGN KEY (session_id) REFERENCES sessions(id)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id);
CREATE INDEX IF NOT EXISTS idx_messages_timestamp ON messages(timestamp);

-- Budgets
CREATE TABLE IF NOT EXISTS budgets (
    budget_id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    monthly_limit_usd REAL NOT NULL,
    consumed_usd REAL DEFAULT 0,
    alert_threshold REAL DEFAULT 0.8,
    reset_day INTEGER DEFAULT 1,
    last_reset_at REAL,
    created_at REAL NOT NULL
);

-- Audit log (immutable)
CREATE TABLE IF NOT EXISTS audit_log (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    agent_id TEXT,
    tool_name TEXT NOT NULL,
    tool_args TEXT NOT NULL,
    tool_result_summary TEXT,
    approval_status TEXT NOT NULL,
    approval_by TEXT,
    cost_usd REAL,
    timestamp REAL NOT NULL,
    model TEXT,
    provider TEXT
);

CREATE TRIGGER IF NOT EXISTS prevent_audit_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is immutable'); END;

CREATE TRIGGER IF NOT EXISTS prevent_audit_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is immutable'); END;

CREATE INDEX IF NOT EXISTS idx_audit_session ON audit_log(session_id);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_log(timestamp DESC);

-- Shared knowledge
CREATE TABLE IF NOT EXISTS shared_knowledge (
    id TEXT PRIMARY KEY,
    domain TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    summary TEXT,
    source_agent_id TEXT NOT NULL,
    source_session_id TEXT,
    confidence REAL DEFAULT 0.7,
    verified_count INTEGER DEFAULT 0,
    tags TEXT,
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL,
    expires_at REAL
);
`;

/** Schema version 2 — Phase 4 additions (memory, todos, skill versions, FTS5, pairing). */
const SCHEMA_V2 = `
-- Memory entries
CREATE TABLE IF NOT EXISTS memory_entries (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    key TEXT NOT NULL,
    content TEXT NOT NULL,
    source TEXT DEFAULT 'agent',
    session_id TEXT,
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL,
    expires_at REAL,
    UNIQUE(category, key)
);

CREATE INDEX IF NOT EXISTS idx_memory_category ON memory_entries(category);
CREATE INDEX IF NOT EXISTS idx_memory_key ON memory_entries(key);

-- Todo items
CREATE TABLE IF NOT EXISTS todo_items (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    content TEXT NOT NULL,
    status TEXT DEFAULT 'pending',
    active_form TEXT,
    parent_id TEXT,
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_todo_session ON todo_items(session_id);
CREATE INDEX IF NOT EXISTS idx_todo_status ON todo_items(status);

-- Skill versions
CREATE TABLE IF NOT EXISTS skill_versions (
    id TEXT PRIMARY KEY,
    skill_name TEXT NOT NULL,
    version INTEGER DEFAULT 1,
    prompt TEXT NOT NULL,
    tools TEXT,
    model TEXT,
    metadata TEXT,
    created_at REAL NOT NULL,
    source TEXT DEFAULT 'manual',
    performance_score REAL,
    UNIQUE(skill_name, version)
);

CREATE INDEX IF NOT EXISTS idx_skill_name ON skill_versions(skill_name);

-- FTS5 full-text search on messages
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
    content,
    role,
    session_id,
    content='messages',
    content_rowid='rowid',
    tokenize='unicode61'
);

CREATE TRIGGER IF NOT EXISTS messages_fts_ai AFTER INSERT ON messages BEGIN
    INSERT INTO messages_fts(rowid, content, role, session_id)
    VALUES (new.rowid, new.content, new.role, new.session_id);
END;

CREATE TRIGGER IF NOT EXISTS messages_fts_ad AFTER DELETE ON messages BEGIN
    INSERT INTO messages_fts(messages_fts, rowid, content, role, session_id)
    VALUES ('delete', old.rowid, old.content, old.role, old.session_id);
END;

-- Pairing requests
CREATE TABLE IF NOT EXISTS pairing_requests (
    id TEXT PRIMARY KEY,
    platform TEXT NOT NULL,
    platform_user_id TEXT NOT NULL,
    display_name TEXT,
    status TEXT DEFAULT 'pending',
    code TEXT NOT NULL,
    created_at REAL NOT NULL,
    expires_at REAL NOT NULL,
    UNIQUE(platform, platform_user_id)
);

CREATE TABLE IF NOT EXISTS paired_users (
    id TEXT PRIMARY KEY,
    platform TEXT NOT NULL,
    platform_user_id TEXT NOT NULL,
    display_name TEXT,
    role TEXT DEFAULT 'user',
    permissions TEXT,
    paired_at REAL NOT NULL,
    UNIQUE(platform, platform_user_id)
);

CREATE INDEX IF NOT EXISTS idx_pairing_status ON pairing_requests(status);
CREATE INDEX IF NOT EXISTS idx_paired_platform ON paired_users(platform);
`;

/** Schema version 3 — budget record persistence. */
const SCHEMA_V3 = `
CREATE TABLE IF NOT EXISTS budget_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    budget_id TEXT NOT NULL,
    amount REAL NOT NULL,
    description TEXT NOT NULL,
    session_id TEXT,
    model TEXT,
    timestamp REAL NOT NULL,
    FOREIGN KEY (budget_id) REFERENCES budgets(budget_id)
);

CREATE INDEX IF NOT EXISTS idx_budget_records_budget ON budget_records(budget_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_budget_records_model ON budget_records(model);
`;

/** Schema version 4 — approval queue and reusable approval rules. */
const SCHEMA_V4 = `
CREATE TABLE IF NOT EXISTS approval_requests (
    id TEXT PRIMARY KEY,
    session_id TEXT,
    agent_id TEXT,
    surface TEXT,
    tool_name TEXT NOT NULL,
    tool_args TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    status TEXT NOT NULL,
    reason TEXT,
    decision_scope TEXT,
    decision_by TEXT,
    decision_reason TEXT,
    decision_at REAL,
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_approval_requests_status
    ON approval_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_approval_requests_fingerprint
    ON approval_requests(fingerprint, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_approval_requests_session
    ON approval_requests(session_id, created_at DESC);

CREATE TABLE IF NOT EXISTS approval_rules (
    id TEXT PRIMARY KEY,
    tool_name TEXT NOT NULL,
    scope TEXT NOT NULL,
    fingerprint TEXT,
    session_id TEXT,
    approved_by TEXT,
    reason TEXT,
    created_at REAL NOT NULL,
    used_at REAL
);

CREATE INDEX IF NOT EXISTS idx_approval_rules_lookup
    ON approval_rules(tool_name, scope, session_id, used_at);
`;
