/** Permission manager — role-based access control for agent capabilities.
 *
 * Three built-in roles: admin, user, guest.
 * Custom permissions can be assigned per-user.
 */

export type Permission =
  | "chat"
  | "tools"
  | "canvas"
  | "subagent"
  | "admin"
  | "cron"
  | "channel.send"
  | "memory.write"
  | "skill.create"
  | "browser"
  | "device"
  | "file"
  | "shell"
  ;

export const ALL_PERMISSIONS: Permission[] = [
  "chat", "tools", "canvas", "subagent", "admin", "cron",
  "channel.send", "memory.write", "skill.create", "browser",
  "device", "file", "shell",
];

export type UserRole = "admin" | "user" | "guest";

export interface UserRestrictions {
  maxTokensPerRequest?: number;
  maxTurnsPerSession?: number;
  allowedModels?: string[];
  rateLimit?: { requests: number; windowMs: number };
}

export interface PermissionCheckResult {
  allowed: boolean;
  reason?: string;
}

export class PermissionManager {
  private rolePermissions: Map<UserRole, Set<Permission>> = new Map();
  private userOverrides: Map<string, { additions: Permission[]; removals: Permission[] }> = new Map();

  constructor() {
    this.rolePermissions.set("admin", new Set(ALL_PERMISSIONS));
    this.rolePermissions.set("user", new Set(["chat", "tools", "canvas", "subagent"]));
    this.rolePermissions.set("guest", new Set(["chat"]));
  }

  /** Check if a role has a specific permission. */
  hasPermission(role: UserRole, permission: Permission, userId?: string): PermissionCheckResult {
    const basePerms = this.rolePermissions.get(role);
    if (!basePerms) return { allowed: false, reason: `Unknown role: ${role}` };

    let has = basePerms.has(permission);

    // Check user-level overrides
    if (userId) {
      const override = this.userOverrides.get(userId);
      if (override) {
        if (override.removals.includes(permission)) {
          has = false;
        }
        if (override.additions.includes(permission)) {
          has = true;
        }
      }
    }

    return {
      allowed: has,
      reason: has ? undefined : `Role '${role}' does not have permission '${permission}'`,
    };
  }

  /** Get all permissions for a role (+user overrides). */
  getPermissions(role: UserRole, userId?: string): Permission[] {
    const basePerms = this.rolePermissions.get(role) ?? new Set();
    const result = new Set(basePerms);

    if (userId) {
      const override = this.userOverrides.get(userId);
      if (override) {
        for (const p of override.removals) result.delete(p);
        for (const p of override.additions) result.add(p);
      }
    }

    return Array.from(result);
  }

  /** Set user-level permission overrides. */
  setUserOverrides(userId: string, additions: Permission[], removals: Permission[]): void {
    this.userOverrides.set(userId, { additions, removals });
  }

  /** Check multiple permissions at once (all must pass). */
  checkAll(role: UserRole, permissions: Permission[], userId?: string): PermissionCheckResult {
    for (const perm of permissions) {
      const check = this.hasPermission(role, perm, userId);
      if (!check.allowed) return check;
    }
    return { allowed: true };
  }

  /** Validate that a tool execution is permitted. */
  validateToolAccess(role: UserRole, toolName: string, userId?: string): PermissionCheckResult {
    const toolPermMap: Record<string, Permission> = {
      // Canvas
      canvas_write: "canvas",
      // Sub-agents
      spawn: "subagent",
      subagents: "subagent",
      sessions_spawn: "subagent",
      subagent_list: "subagent",
      subagent_kill: "subagent",
      // Browser
      browser: "browser",
      // Todo / general tools
      todo_write: "tools",
      todo_read: "tools",
      echo: "tools",
      // File tools
      file_read: "file",
      file_write: "file",
      file_edit: "file",
      list_dir: "file",
      apply_patch: "file",
      // Shell
      exec: "shell",
      shell: "shell",
      process: "shell",
      // Cron
      cron: "cron",
      // Channel messaging
      message: "channel.send",
      // Memory
      memory_write: "memory.write",
      memory_search: "tools",
      memory_get: "tools",
      // Device/pairing
      devices: "device",
      // Skills
      update_plan: "tools",
      // Config
      config: "admin",
      // Sessions
      sessions_list: "tools",
      sessions_history: "tools",
      sessions_send: "tools",
      session_status: "tools",
      sessions_yield: "tools",
      // Agents
      agents_list: "tools",
      // Web
      web_fetch: "tools",
      web_search: "tools",
      // Feedback
      feedback: "tools",
    };

    const requiredPerm = toolPermMap[toolName];
    // If no mapping, default to 'tools' permission for generic/unlisted tools
    const perm = requiredPerm ?? "tools";

    return this.hasPermission(role, perm, userId);
  }
}
