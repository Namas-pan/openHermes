/** Audit log service - immutable audit trail.
 *
 * Provides append-only logging of tool calls, approvals, and cost tracking.
 * Uses the shared database when available and falls back to in-memory storage
 * only when no persistence layer is provided.
 */

import { randomInt } from "node:crypto";
import type { DatabaseApi } from "../persistence/database.js";
import { DatabaseManager } from "../persistence/database.js";
import type { AuditEntry, AuditQuery, AuditStats, ApprovalStatus } from "./types.js";

type AuditStorage = DatabaseManager | DatabaseApi | undefined;

export class AuditService {
  private entries: AuditEntry[] = [];
  private counter = 0;
  private db: DatabaseApi | null = null;
  private dbManager: DatabaseManager | null = null;

  constructor(storage?: AuditStorage) {
    if (storage instanceof DatabaseManager) {
      this.dbManager = storage;
      this.db = storage.getDb();
      return;
    }
    this.db = storage ?? null;
  }

  /** Append an audit entry. Returns the created entry with generated ID. */
  append(input: Omit<AuditEntry, "id" | "timestamp">): AuditEntry {
    if (!this.db) {
      this.counter++;
      const entry: AuditEntry = {
        ...input,
        id: `audit_${this.counter}_${Date.now()}`,
        timestamp: new Date(),
      };
      this.entries.push(entry);
      return { ...entry };
    }

    const entry: AuditEntry = {
      ...input,
      id: `audit_${Date.now().toString(36)}_${randomInt(1000, 9999)}`,
      timestamp: new Date(),
    };
    this.db.run(
      `INSERT INTO audit_log
       (id, session_id, agent_id, tool_name, tool_args, tool_result_summary,
        approval_status, approval_by, cost_usd, timestamp, model, provider)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.id,
        entry.sessionId,
        entry.agentId ?? null,
        entry.toolName,
        entry.toolArgs,
        entry.toolResultSummary ?? null,
        entry.approvalStatus,
        entry.approvalBy ?? null,
        entry.costUsd ?? null,
        entry.timestamp.getTime(),
        entry.model ?? null,
        entry.provider ?? null,
      ],
    );
    this.save();
    return entry;
  }

  /** Query audit entries with filters. */
  query(query: AuditQuery): AuditEntry[] {
    if (!this.db) {
      return this.queryInMemory(query);
    }

    const { whereSql, params } = this.buildWhereClause(query);
    const limitSql = query.limit != null ? " LIMIT ?" : "";
    const offsetSql = query.offset != null ? " OFFSET ?" : "";
    const stmt = this.db.prepare(
      `SELECT id, session_id, agent_id, tool_name, tool_args, tool_result_summary,
              approval_status, approval_by, cost_usd, timestamp, model, provider
       FROM audit_log
       ${whereSql}
       ORDER BY timestamp DESC, id DESC${limitSql}${offsetSql}`,
    );

    const finalParams = [...params];
    if (query.limit != null) finalParams.push(query.limit);
    if (query.offset != null) finalParams.push(query.offset);
    stmt.bind(finalParams);

    const results: AuditEntry[] = [];
    try {
      while (stmt.step()) {
        results.push(this.toEntry(stmt.getAsObject() as Record<string, unknown>));
      }
    } finally {
      stmt.free();
    }
    return results;
  }

  /** Get audit statistics. */
  getStats(query?: Partial<AuditQuery>): AuditStats {
    const entries = this.query({
      sessionId: query?.sessionId,
      agentId: query?.agentId,
      toolName: query?.toolName,
      approvalStatus: query?.approvalStatus,
      fromTime: query?.fromTime,
      toTime: query?.toTime,
    });

    const byTool: Record<string, number> = {};
    const byStatus: Record<ApprovalStatus, number> = {
      auto_approved: 0,
      pending: 0,
      approved: 0,
      denied: 0,
    };
    let totalCost = 0;

    for (const entry of entries) {
      byTool[entry.toolName] = (byTool[entry.toolName] ?? 0) + 1;
      byStatus[entry.approvalStatus]++;
      if (entry.costUsd) totalCost += entry.costUsd;
    }

    return {
      totalEntries: entries.length,
      byTool,
      byStatus,
      totalCostUsd: Math.round(totalCost * 10000) / 10000,
    };
  }

  /** Get a single entry by ID. */
  getById(id: string): AuditEntry | undefined {
    if (!this.db) {
      return this.entries.find((e) => e.id === id);
    }

    const stmt = this.db.prepare(
      `SELECT id, session_id, agent_id, tool_name, tool_args, tool_result_summary,
              approval_status, approval_by, cost_usd, timestamp, model, provider
       FROM audit_log
       WHERE id = ?`,
    );
    stmt.bind([id]);
    try {
      if (!stmt.step()) return undefined;
      return this.toEntry(stmt.getAsObject() as Record<string, unknown>);
    } finally {
      stmt.free();
    }
  }

  /** Count entries matching a query. */
  count(query?: Partial<AuditQuery>): number {
    if (!this.db) {
      let entries = [...this.entries];
      if (query?.sessionId) entries = entries.filter((e) => e.sessionId === query.sessionId);
      if (query?.agentId) entries = entries.filter((e) => e.agentId === query.agentId);
      if (query?.toolName) entries = entries.filter((e) => e.toolName === query.toolName);
      if (query?.approvalStatus) entries = entries.filter((e) => e.approvalStatus === query.approvalStatus);
      return entries.length;
    }

    const { whereSql, params } = this.buildWhereClause(query);
    const stmt = this.db.prepare(`SELECT COUNT(*) as cnt FROM audit_log ${whereSql}`);
    stmt.bind(params);
    try {
      if (!stmt.step()) return 0;
      const row = stmt.getAsObject() as Record<string, unknown>;
      return Number(row.cnt ?? 0);
    } finally {
      stmt.free();
    }
  }

  /** Total number of entries. */
  get size(): number {
    return this.count();
  }

  private queryInMemory(query: AuditQuery): AuditEntry[] {
    let results = [...this.entries];

    if (query.sessionId) {
      results = results.filter((e) => e.sessionId === query.sessionId);
    }
    if (query.agentId) {
      results = results.filter((e) => e.agentId === query.agentId);
    }
    if (query.toolName) {
      results = results.filter((e) => e.toolName === query.toolName);
    }
    if (query.approvalStatus) {
      results = results.filter((e) => e.approvalStatus === query.approvalStatus);
    }
    if (query.fromTime) {
      results = results.filter((e) => e.timestamp >= query.fromTime!);
    }
    if (query.toTime) {
      results = results.filter((e) => e.timestamp <= query.toTime!);
    }

    results.sort((a, b) => {
      const timeDiff = b.timestamp.getTime() - a.timestamp.getTime();
      if (timeDiff !== 0) return timeDiff;
      return this.entries.indexOf(b) - this.entries.indexOf(a);
    });

    const offset = query.offset ?? 0;
    const limit = query.limit ?? 100;
    return results.slice(offset, offset + limit);
  }

  private buildWhereClause(query?: Partial<AuditQuery>): {
    whereSql: string;
    params: Array<string | number>;
  } {
    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (query?.sessionId) {
      conditions.push("session_id = ?");
      params.push(query.sessionId);
    }
    if (query?.agentId) {
      conditions.push("agent_id = ?");
      params.push(query.agentId);
    }
    if (query?.toolName) {
      conditions.push("tool_name = ?");
      params.push(query.toolName);
    }
    if (query?.approvalStatus) {
      conditions.push("approval_status = ?");
      params.push(query.approvalStatus);
    }
    if (query?.fromTime) {
      conditions.push("timestamp >= ?");
      params.push(query.fromTime.getTime());
    }
    if (query?.toTime) {
      conditions.push("timestamp <= ?");
      params.push(query.toTime.getTime());
    }

    return {
      whereSql: conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "",
      params,
    };
  }

  private toEntry(row: Record<string, unknown>): AuditEntry {
    return {
      id: row.id as string,
      sessionId: row.session_id as string,
      agentId: (row.agent_id as string | null) ?? undefined,
      toolName: row.tool_name as string,
      toolArgs: row.tool_args as string,
      toolResultSummary: (row.tool_result_summary as string | null) ?? undefined,
      approvalStatus: row.approval_status as ApprovalStatus,
      approvalBy: (row.approval_by as string | null) ?? undefined,
      costUsd: row.cost_usd == null ? undefined : Number(row.cost_usd),
      timestamp: new Date(Number(row.timestamp)),
      model: (row.model as string | null) ?? undefined,
      provider: (row.provider as string | null) ?? undefined,
    };
  }

  private save(): void {
    this.dbManager?.save();
  }
}
