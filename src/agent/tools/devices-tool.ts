/** devices tool — manage paired devices and users.
 *
 * Adapted from OpenClaw's nodes tool for OpenHermes's pairing system.
 * Supports listing paired users, managing pairing requests, and device status.
 */

import type { ToolHandler } from "../tool-registry.js";
import { readStringParam } from "./common.js";

interface DevicesDeps {
  ensureDb: () => Promise<import("../../core/persistence/database.js").DatabaseManager>;
}

export function createDevicesTool(deps: DevicesDeps): ToolHandler {
  return {
    definition: {
      name: "devices",
      description:
        "管理已配对的用户和设备。支持查看配对状态、批准/拒绝配对请求。" +
        "用于管理哪些用户/设备有权与系统交互。",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["status", "pending", "approve", "reject", "unpair"],
            description: "操作：status=查看已配对用户，pending=查看待审批请求，approve=批准，reject=拒绝，unpair=取消配对",
          },
          request_id: {
            type: "string",
            description: "配对请求 ID（approve/reject 操作需要）",
          },
          platform: {
            type: "string",
            description: "平台名称（unpair 操作需要）",
          },
          platform_user_id: {
            type: "string",
            description: "平台用户 ID（unpair 操作需要）",
          },
          role: {
            type: "string",
            enum: ["admin", "user", "guest"],
            description: "批准时分配的角色（默认 user）",
          },
        },
        required: ["action"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const action = readStringParam(args, "action");

      try {
        const dbManager = await deps.ensureDb();
        const db = dbManager.getDb();

        if (action === "status") {
          // List all paired users
          const stmt = db.prepare(
            "SELECT id, platform, platform_user_id, display_name, role, permissions, paired_at FROM paired_users ORDER BY paired_at DESC"
          );
          const users: Array<Record<string, unknown>> = [];
          while (stmt.step()) {
            const row = stmt.getAsObject();
            users.push(row);
          }
          stmt.free();
          return JSON.stringify({ count: users.length, paired_users: users });
        }

        if (action === "pending") {
          const stmt = db.prepare(
            "SELECT id, platform, platform_user_id, display_name, code, status, created_at FROM pairing_requests WHERE status = 'pending' ORDER BY created_at DESC"
          );
          const requests: Array<Record<string, unknown>> = [];
          while (stmt.step()) {
            const row = stmt.getAsObject();
            requests.push(row);
          }
          stmt.free();
          return JSON.stringify({ count: requests.length, pending_requests: requests });
        }

        if (action === "approve") {
          const requestId = readStringParam(args, "request_id");
          if (!requestId) return JSON.stringify({ error: "Missing 'request_id'" });

          const role = readStringParam(args, "role") || "user";

          // Find the pending request
          const stmt = db.prepare(
            "SELECT id, platform, platform_user_id, display_name FROM pairing_requests WHERE id = ? AND status = 'pending'"
          );
          stmt.bind([requestId]);
          if (!stmt.step()) {
            stmt.free();
            return JSON.stringify({ error: "Pending request not found", requestId });
          }
          const req = stmt.getAsObject();
          stmt.free();

          // Create paired user
          const userId = `user_${Date.now().toString(36)}`;
          db.run(
            "INSERT INTO paired_users (id, platform, platform_user_id, display_name, role, permissions, paired_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            [userId, req.platform, req.platform_user_id, req.display_name, role, "[]", Date.now()]
          );

          // Update request status
          db.run("UPDATE pairing_requests SET status = 'approved' WHERE id = ?", [requestId]);

          return JSON.stringify({
            status: "approved",
            requestId,
            userId,
            platform: req.platform,
            role,
          });
        }

        if (action === "reject") {
          const requestId = readStringParam(args, "request_id");
          if (!requestId) return JSON.stringify({ error: "Missing 'request_id'" });

          db.run("UPDATE pairing_requests SET status = 'rejected' WHERE id = ?", [requestId]);
          return JSON.stringify({ status: "rejected", requestId });
        }

        if (action === "unpair") {
          const platform = readStringParam(args, "platform");
          const platformUserId = readStringParam(args, "platform_user_id");
          if (!platform || !platformUserId) {
            return JSON.stringify({ error: "Missing 'platform' and 'platform_user_id'" });
          }

          db.run(
            "DELETE FROM paired_users WHERE platform = ? AND platform_user_id = ?",
            [platform, platformUserId]
          );
          return JSON.stringify({ status: "unpaired", platform, platformUserId });
        }

        return JSON.stringify({ error: `Unknown action: ${action}` });
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
