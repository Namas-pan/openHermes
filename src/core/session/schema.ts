/** Session store SQL schema.
 *
 * Ported from Hermes hermes_state.py with OpenHermes extensions.
 * Uses sql.js (WASM SQLite) instead of Python's sqlite3.
 */

export const SCHEMA_SQL = `
-- Sessions table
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

-- Messages table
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
`;

// Future tables for later phases (created now so schema is ready)
export const FUTURE_TABLES_SQL = `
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
