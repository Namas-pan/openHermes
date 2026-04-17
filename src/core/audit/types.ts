/** Audit log types. */

export type ApprovalStatus = "auto_approved" | "pending" | "approved" | "denied";

export interface AuditEntry {
  id: string;
  sessionId: string;
  agentId?: string;
  toolName: string;
  toolArgs: string;
  toolResultSummary?: string;
  approvalStatus: ApprovalStatus;
  approvalBy?: string;
  costUsd?: number;
  timestamp: Date;
  model?: string;
  provider?: string;
}

export interface AuditQuery {
  sessionId?: string;
  agentId?: string;
  toolName?: string;
  approvalStatus?: ApprovalStatus;
  fromTime?: Date;
  toTime?: Date;
  limit?: number;
  offset?: number;
}

export interface AuditStats {
  totalEntries: number;
  byTool: Record<string, number>;
  byStatus: Record<ApprovalStatus, number>;
  totalCostUsd: number;
}
