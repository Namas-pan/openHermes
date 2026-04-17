/** User pairing system — DM-based device/user approval.
 *
 * Inspired by OpenClaw's pairing flow:
 * Unknown user sends message → generate 6-digit code → admin approves → user whitelisted.
 */

import { randomInt } from "node:crypto";
import type { DatabaseApi } from "../persistence/database.js";

export interface PairingRequest {
  id: string;
  platform: string;
  platformUserId: string;
  displayName: string | null;
  status: "pending" | "approved" | "rejected";
  code: string;
  createdAt: number;
  expiresAt: number;
}

export interface PairedUser {
  id: string;
  platform: string;
  platformUserId: string;
  displayName: string | null;
  role: "admin" | "user" | "guest";
  permissions: string[];
  pairedAt: number;
}

const CODE_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes

export class PairingManager {
  private db: DatabaseApi;

  constructor(db: DatabaseApi) {
    this.db = db;
  }

  /** Check if a platform user is already paired. */
  isPaired(platform: string, platformUserId: string): boolean {
    const stmt = this.db.prepare("SELECT id FROM paired_users WHERE platform = ? AND platform_user_id = ?");
    stmt.bind([platform, platformUserId]);
    const exists = stmt.step();
    stmt.free();
    return exists;
  }

  /** Get a paired user by platform identity. */
  getPairedUser(platform: string, platformUserId: string): PairedUser | null {
    const stmt = this.db.prepare(
      "SELECT id, platform, platform_user_id, display_name, role, permissions, paired_at FROM paired_users WHERE platform = ? AND platform_user_id = ?"
    );
    stmt.bind([platform, platformUserId]);

    if (!stmt.step()) {
      stmt.free();
      return null;
    }

    const row = stmt.getAsObject() as Record<string, unknown>;
    stmt.free();

    return {
      id: row.id as string,
      platform: row.platform as string,
      platformUserId: row.platform_user_id as string,
      displayName: row.display_name as string | null,
      role: row.role as PairedUser["role"],
      permissions: JSON.parse((row.permissions as string) || "[]"),
      pairedAt: row.paired_at as number,
    };
  }

  /** Create a pairing request for an unknown user. */
  createRequest(platform: string, platformUserId: string, displayName?: string): PairingRequest {
    // Check for existing pending request
    const stmt = this.db.prepare(
      "SELECT id, code, created_at, expires_at FROM pairing_requests WHERE platform = ? AND platform_user_id = ? AND status = 'pending'"
    );
    stmt.bind([platform, platformUserId]);

    if (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      stmt.free();
      const expiresAt = row.expires_at as number;
      if (expiresAt > Date.now()) {
        return {
          id: row.id as string,
          platform,
          platformUserId,
          displayName: displayName ?? null,
          status: "pending",
          code: row.code as string,
          createdAt: row.created_at as number,
          expiresAt,
        };
      }
    }
    stmt.free();

    const id = `pair_${Date.now().toString(36)}_${randomInt(1000, 9999)}`;
    const code = String(randomInt(100000, 999999));
    const now = Date.now();

    this.db.run(
      "INSERT OR REPLACE INTO pairing_requests (id, platform, platform_user_id, display_name, status, code, created_at, expires_at) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)",
      [id, platform, platformUserId, displayName ?? null, code, now, now + CODE_EXPIRY_MS],
    );

    return {
      id,
      platform,
      platformUserId,
      displayName: displayName ?? null,
      status: "pending",
      code,
      createdAt: now,
      expiresAt: now + CODE_EXPIRY_MS,
    };
  }

  /** List all pending pairing requests. */
  listPending(): PairingRequest[] {
    const now = Date.now();
    const results = this.db.exec(
      `SELECT id, platform, platform_user_id, display_name, status, code, created_at, expires_at
       FROM pairing_requests WHERE status = 'pending' AND expires_at > ${now}`,
    );
    if (results.length === 0) return [];
    const cols = results[0]!.columns;
    return results[0]!.values.map((row) => ({
      id: row[cols.indexOf("id")] as string,
      platform: row[cols.indexOf("platform")] as string,
      platformUserId: row[cols.indexOf("platform_user_id")] as string,
      displayName: row[cols.indexOf("display_name")] as string | null,
      status: row[cols.indexOf("status")] as PairingRequest["status"],
      code: row[cols.indexOf("code")] as string,
      createdAt: row[cols.indexOf("created_at")] as number,
      expiresAt: row[cols.indexOf("expires_at")] as number,
    }));
  }

  /** Approve a pairing request by ID. */
  approve(requestId: string, role: PairedUser["role"] = "user", permissions?: string[]): PairedUser | null {
    const stmt = this.db.prepare(
      "SELECT platform, platform_user_id, display_name FROM pairing_requests WHERE id = ? AND status = 'pending'"
    );
    stmt.bind([requestId]);

    if (!stmt.step()) {
      stmt.free();
      return null;
    }

    const row = stmt.getAsObject() as Record<string, unknown>;
    stmt.free();

    const platform = row.platform as string;
    const platformUserId = row.platform_user_id as string;
    const displayName = row.display_name as string | null;

    // Update request status
    this.db.run("UPDATE pairing_requests SET status = 'approved' WHERE id = ?", [requestId]);

    // Create paired user
    const userId = `user_${Date.now().toString(36)}`;
    const defaultPerms = permissions ?? getDefaultPermissions(role);
    const now = Date.now();

    this.db.run(
      "INSERT OR REPLACE INTO paired_users (id, platform, platform_user_id, display_name, role, permissions, paired_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [userId, platform, platformUserId, displayName, role, JSON.stringify(defaultPerms), now],
    );

    return {
      id: userId,
      platform,
      platformUserId,
      displayName,
      role,
      permissions: defaultPerms,
      pairedAt: now,
    };
  }

  /** Reject a pairing request. */
  reject(requestId: string): boolean {
    this.db.run("UPDATE pairing_requests SET status = 'rejected' WHERE id = ?", [requestId]);
    return true;
  }

  /** Remove a paired user (unpair). */
  unpair(platform: string, platformUserId: string): boolean {
    this.db.run(
      "DELETE FROM paired_users WHERE platform = ? AND platform_user_id = ?",
      [platform, platformUserId],
    );
    return true;
  }
}

function getDefaultPermissions(role: PairedUser["role"]): string[] {
  switch (role) {
    case "admin":
      return ["chat", "tools", "canvas", "subagent", "admin", "cron", "channel.send", "memory.write", "skill.create", "browser", "device", "file", "shell"];
    case "user":
      return ["chat", "tools", "canvas", "subagent"];
    case "guest":
      return ["chat"];
  }
}
