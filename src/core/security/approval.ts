/** Approval manager — persistent/manual approval queue for high-risk tools. */

import type { DatabaseManager } from "../persistence/database.js";

export type ApprovalScope = "once" | "session" | "always";
export type ApprovalRequestStatus = "pending" | "approved" | "rejected";

export interface ApprovalRequest {
  id: string;
  sessionId?: string;
  agentId?: string;
  surface?: string;
  toolName: string;
  toolArgs: string;
  fingerprint: string;
  status: ApprovalRequestStatus;
  reason?: string;
  decisionScope?: ApprovalScope;
  decisionBy?: string;
  decisionReason?: string;
  decisionAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ApprovalRule {
  id: string;
  toolName: string;
  scope: ApprovalScope;
  fingerprint?: string;
  sessionId?: string;
  approvedBy?: string;
  reason?: string;
  createdAt: Date;
  usedAt?: Date;
}

export interface ApprovalQuery {
  status?: ApprovalRequestStatus;
  toolName?: string;
  sessionId?: string;
  limit?: number;
  offset?: number;
}

export interface ApprovalRequestInput {
  sessionId?: string;
  agentId?: string;
  surface?: string;
  toolName: string;
  toolArgs: Record<string, unknown> | string;
  reason?: string;
}

export interface ApprovalDecision {
  outcome: "approved" | "pending" | "rejected";
  request?: ApprovalRequest;
  rule?: ApprovalRule;
  created?: boolean;
  argsJson: string;
  fingerprint: string;
}

export interface ApprovalResolution {
  request: ApprovalRequest;
  rule: ApprovalRule;
}

export class ApprovalManager {
  private dbManager: DatabaseManager | null;
  private requests: ApprovalRequest[] = [];
  private rules: ApprovalRule[] = [];

  constructor(dbManager?: DatabaseManager | null) {
    this.dbManager = dbManager ?? null;
  }

  get isPersistent(): boolean {
    return this.dbManager !== null;
  }

  attachDatabase(dbManager: DatabaseManager): void {
    if (this.dbManager === dbManager) return;
    this.dbManager = dbManager;

    if (this.requests.length === 0 && this.rules.length === 0) return;

    dbManager.transaction(() => {
      const db = dbManager.getDb();
      for (const request of this.requests) {
        db.run(
          `INSERT OR REPLACE INTO approval_requests
            (id, session_id, agent_id, surface, tool_name, tool_args, fingerprint,
             status, reason, decision_scope, decision_by, decision_reason, decision_at,
             created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            request.id,
            request.sessionId ?? null,
            request.agentId ?? null,
            request.surface ?? null,
            request.toolName,
            request.toolArgs,
            request.fingerprint,
            request.status,
            request.reason ?? null,
            request.decisionScope ?? null,
            request.decisionBy ?? null,
            request.decisionReason ?? null,
            request.decisionAt?.getTime() ?? null,
            request.createdAt.getTime(),
            request.updatedAt.getTime(),
          ],
        );
      }

      for (const rule of this.rules) {
        db.run(
          `INSERT OR REPLACE INTO approval_rules
            (id, tool_name, scope, fingerprint, session_id, approved_by, reason, created_at, used_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            rule.id,
            rule.toolName,
            rule.scope,
            rule.fingerprint ?? null,
            rule.sessionId ?? null,
            rule.approvedBy ?? null,
            rule.reason ?? null,
            rule.createdAt.getTime(),
            rule.usedAt?.getTime() ?? null,
          ],
        );
      }
    });

    this.requests = [];
    this.rules = [];
  }

  request(input: ApprovalRequestInput): ApprovalDecision {
    const argsJson = typeof input.toolArgs === "string"
      ? input.toolArgs
      : stableStringify(input.toolArgs);
    const fingerprint = buildFingerprint(input.toolName, input.sessionId, argsJson);

    const matchedRule = this.findMatchingRule(input.toolName, input.sessionId, fingerprint);
    if (matchedRule) {
      if (matchedRule.scope === "once" && !matchedRule.usedAt) {
        this.markRuleUsed(matchedRule.id);
      }
      return {
        outcome: "approved",
        rule: this.getRuleById(matchedRule.id) ?? matchedRule,
        argsJson,
        fingerprint,
      };
    }

    const existing = this.findLatestRequestByFingerprint(fingerprint);
    if (existing?.status === "rejected") {
      return { outcome: "rejected", request: existing, argsJson, fingerprint };
    }
    if (existing?.status === "pending") {
      return { outcome: "pending", request: existing, created: false, argsJson, fingerprint };
    }

    const createdAt = new Date();
    const request: ApprovalRequest = {
      id: `approval_${createdAt.getTime().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      sessionId: input.sessionId,
      agentId: input.agentId,
      surface: input.surface,
      toolName: input.toolName,
      toolArgs: argsJson,
      fingerprint,
      status: "pending",
      reason: input.reason,
      createdAt,
      updatedAt: createdAt,
    };

    this.insertRequest(request);
    return { outcome: "pending", request, created: true, argsJson, fingerprint };
  }

  approve(
    requestId: string,
    scope: ApprovalScope = "once",
    approvedBy = "operator",
    reason?: string,
  ): ApprovalResolution | null {
    const request = this.getById(requestId);
    if (!request || request.status === "approved") return null;

    const effectiveScope = scope === "session" && !request.sessionId ? "once" : scope;
    const now = new Date();
    const rule: ApprovalRule = {
      id: `approval_rule_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      toolName: request.toolName,
      scope: effectiveScope,
      fingerprint: effectiveScope === "once" ? request.fingerprint : undefined,
      sessionId: effectiveScope === "session" ? request.sessionId : undefined,
      approvedBy,
      reason,
      createdAt: now,
    };

    this.insertRule(rule);

    const updated: ApprovalRequest = {
      ...request,
      status: "approved",
      decisionScope: effectiveScope,
      decisionBy: approvedBy,
      decisionReason: reason,
      decisionAt: now,
      updatedAt: now,
    };
    this.updateRequest(updated);
    return { request: updated, rule };
  }

  reject(requestId: string, deniedBy = "operator", reason?: string): ApprovalRequest | null {
    const request = this.getById(requestId);
    if (!request || request.status === "rejected" || request.status === "approved") return null;

    const updated: ApprovalRequest = {
      ...request,
      status: "rejected",
      decisionBy: deniedBy,
      decisionReason: reason,
      decisionAt: new Date(),
      updatedAt: new Date(),
    };
    this.updateRequest(updated);
    return updated;
  }

  list(query?: ApprovalQuery): ApprovalRequest[] {
    if (this.dbManager) {
      const conditions: string[] = [];
      const params: unknown[] = [];

      if (query?.status) {
        conditions.push("status = ?");
        params.push(query.status);
      }
      if (query?.toolName) {
        conditions.push("tool_name = ?");
        params.push(query.toolName);
      }
      if (query?.sessionId) {
        conditions.push("session_id = ?");
        params.push(query.sessionId);
      }

      let sql =
        `SELECT id, session_id, agent_id, surface, tool_name, tool_args, fingerprint,
                status, reason, decision_scope, decision_by, decision_reason, decision_at,
                created_at, updated_at
           FROM approval_requests`;
      if (conditions.length > 0) {
        sql += ` WHERE ${conditions.join(" AND ")}`;
      }
      sql += " ORDER BY created_at DESC";
      if (query?.limit != null) sql += ` LIMIT ${Number(query.limit)}`;
      if (query?.offset != null) sql += ` OFFSET ${Number(query.offset)}`;

      const db = this.dbManager.getDb();
      const stmt = db.prepare(sql);
      stmt.bind(params);
      const items: ApprovalRequest[] = [];
      while (stmt.step()) {
        items.push(mapRequestRow(stmt.getAsObject() as Record<string, unknown>));
      }
      stmt.free();
      return items;
    }

    let items = [...this.requests];
    if (query?.status) items = items.filter((item) => item.status === query.status);
    if (query?.toolName) items = items.filter((item) => item.toolName === query.toolName);
    if (query?.sessionId) items = items.filter((item) => item.sessionId === query.sessionId);
    items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    if (query?.offset) items = items.slice(query.offset);
    if (query?.limit != null) items = items.slice(0, query.limit);
    return items;
  }

  getById(id: string): ApprovalRequest | null {
    if (this.dbManager) {
      const db = this.dbManager.getDb();
      const stmt = db.prepare(
        `SELECT id, session_id, agent_id, surface, tool_name, tool_args, fingerprint,
                status, reason, decision_scope, decision_by, decision_reason, decision_at,
                created_at, updated_at
           FROM approval_requests WHERE id = ? LIMIT 1`,
      );
      stmt.bind([id]);
      const item = stmt.step()
        ? mapRequestRow(stmt.getAsObject() as Record<string, unknown>)
        : null;
      stmt.free();
      return item;
    }

    return this.requests.find((item) => item.id === id) ?? null;
  }

  countPending(): number {
    if (this.dbManager) {
      const db = this.dbManager.getDb();
      const stmt = db.prepare("SELECT COUNT(*) as cnt FROM approval_requests WHERE status = 'pending'");
      stmt.step();
      const row = stmt.getAsObject() as Record<string, unknown>;
      stmt.free();
      return Number(row.cnt ?? 0);
    }
    return this.requests.filter((item) => item.status === "pending").length;
  }

  private findMatchingRule(toolName: string, sessionId: string | undefined, fingerprint: string): ApprovalRule | null {
    const rules = this.listRulesForTool(toolName);
    return rules.find((rule) => {
      if (rule.scope === "once") {
        return !rule.usedAt && rule.fingerprint === fingerprint;
      }
      if (rule.scope === "session") {
        return !!sessionId && rule.sessionId === sessionId;
      }
      return rule.scope === "always";
    }) ?? null;
  }

  private listRulesForTool(toolName: string): ApprovalRule[] {
    if (this.dbManager) {
      const db = this.dbManager.getDb();
      const stmt = db.prepare(
        `SELECT id, tool_name, scope, fingerprint, session_id, approved_by, reason, created_at, used_at
           FROM approval_rules
          WHERE tool_name = ?
          ORDER BY created_at DESC`,
      );
      stmt.bind([toolName]);
      const items: ApprovalRule[] = [];
      while (stmt.step()) {
        items.push(mapRuleRow(stmt.getAsObject() as Record<string, unknown>));
      }
      stmt.free();
      return items;
    }

    return this.rules
      .filter((item) => item.toolName === toolName)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  private getRuleById(id: string): ApprovalRule | null {
    if (this.dbManager) {
      const db = this.dbManager.getDb();
      const stmt = db.prepare(
        `SELECT id, tool_name, scope, fingerprint, session_id, approved_by, reason, created_at, used_at
           FROM approval_rules WHERE id = ? LIMIT 1`,
      );
      stmt.bind([id]);
      const item = stmt.step()
        ? mapRuleRow(stmt.getAsObject() as Record<string, unknown>)
        : null;
      stmt.free();
      return item;
    }
    return this.rules.find((item) => item.id === id) ?? null;
  }

  private markRuleUsed(id: string): void {
    if (this.dbManager) {
      const now = Date.now();
      this.dbManager.getDb().run("UPDATE approval_rules SET used_at = ? WHERE id = ?", [now, id]);
      this.dbManager.save();
      return;
    }

    const index = this.rules.findIndex((item) => item.id === id);
    if (index >= 0) {
      this.rules[index] = { ...this.rules[index]!, usedAt: new Date() };
    }
  }

  private findLatestRequestByFingerprint(fingerprint: string): ApprovalRequest | null {
    if (this.dbManager) {
      const db = this.dbManager.getDb();
      const stmt = db.prepare(
        `SELECT id, session_id, agent_id, surface, tool_name, tool_args, fingerprint,
                status, reason, decision_scope, decision_by, decision_reason, decision_at,
                created_at, updated_at
           FROM approval_requests
          WHERE fingerprint = ? AND status IN ('pending', 'rejected')
          ORDER BY created_at DESC
          LIMIT 1`,
      );
      stmt.bind([fingerprint]);
      const item = stmt.step()
        ? mapRequestRow(stmt.getAsObject() as Record<string, unknown>)
        : null;
      stmt.free();
      return item;
    }

    return this.requests
      .filter((item) => item.fingerprint === fingerprint && (item.status === "pending" || item.status === "rejected"))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null;
  }

  private insertRequest(request: ApprovalRequest): void {
    if (this.dbManager) {
      this.dbManager.getDb().run(
        `INSERT INTO approval_requests
          (id, session_id, agent_id, surface, tool_name, tool_args, fingerprint,
           status, reason, decision_scope, decision_by, decision_reason, decision_at,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          request.id,
          request.sessionId ?? null,
          request.agentId ?? null,
          request.surface ?? null,
          request.toolName,
          request.toolArgs,
          request.fingerprint,
          request.status,
          request.reason ?? null,
          request.decisionScope ?? null,
          request.decisionBy ?? null,
          request.decisionReason ?? null,
          request.decisionAt?.getTime() ?? null,
          request.createdAt.getTime(),
          request.updatedAt.getTime(),
        ],
      );
      this.dbManager.save();
      return;
    }

    this.requests.unshift(request);
  }

  private updateRequest(request: ApprovalRequest): void {
    if (this.dbManager) {
      this.dbManager.getDb().run(
        `UPDATE approval_requests
            SET status = ?, reason = ?, decision_scope = ?, decision_by = ?,
                decision_reason = ?, decision_at = ?, updated_at = ?
          WHERE id = ?`,
        [
          request.status,
          request.reason ?? null,
          request.decisionScope ?? null,
          request.decisionBy ?? null,
          request.decisionReason ?? null,
          request.decisionAt?.getTime() ?? null,
          request.updatedAt.getTime(),
          request.id,
        ],
      );
      this.dbManager.save();
      return;
    }

    const index = this.requests.findIndex((item) => item.id === request.id);
    if (index >= 0) this.requests[index] = request;
  }

  private insertRule(rule: ApprovalRule): void {
    if (this.dbManager) {
      this.dbManager.getDb().run(
        `INSERT INTO approval_rules
          (id, tool_name, scope, fingerprint, session_id, approved_by, reason, created_at, used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          rule.id,
          rule.toolName,
          rule.scope,
          rule.fingerprint ?? null,
          rule.sessionId ?? null,
          rule.approvedBy ?? null,
          rule.reason ?? null,
          rule.createdAt.getTime(),
          rule.usedAt?.getTime() ?? null,
        ],
      );
      this.dbManager.save();
      return;
    }

    this.rules.unshift(rule);
  }
}

function buildFingerprint(toolName: string, sessionId: string | undefined, argsJson: string): string {
  return `${toolName}::${sessionId ?? "-"}::${argsJson}`;
}

function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const inner = (value as Record<string, unknown>)[key];
      if (inner !== undefined) output[key] = sortValue(inner);
    }
    return output;
  }
  return value;
}

function mapRequestRow(row: Record<string, unknown>): ApprovalRequest {
  return {
    id: String(row.id),
    sessionId: nullableString(row.session_id),
    agentId: nullableString(row.agent_id),
    surface: nullableString(row.surface),
    toolName: String(row.tool_name),
    toolArgs: String(row.tool_args),
    fingerprint: String(row.fingerprint),
    status: String(row.status) as ApprovalRequestStatus,
    reason: nullableString(row.reason),
    decisionScope: nullableString(row.decision_scope) as ApprovalScope | undefined,
    decisionBy: nullableString(row.decision_by),
    decisionReason: nullableString(row.decision_reason),
    decisionAt: nullableDate(row.decision_at),
    createdAt: new Date(Number(row.created_at)),
    updatedAt: new Date(Number(row.updated_at)),
  };
}

function mapRuleRow(row: Record<string, unknown>): ApprovalRule {
  return {
    id: String(row.id),
    toolName: String(row.tool_name),
    scope: String(row.scope) as ApprovalScope,
    fingerprint: nullableString(row.fingerprint),
    sessionId: nullableString(row.session_id),
    approvedBy: nullableString(row.approved_by),
    reason: nullableString(row.reason),
    createdAt: new Date(Number(row.created_at)),
    usedAt: nullableDate(row.used_at),
  };
}

function nullableString(value: unknown): string | undefined {
  return value == null ? undefined : String(value);
}

function nullableDate(value: unknown): Date | undefined {
  return value == null ? undefined : new Date(Number(value));
}
