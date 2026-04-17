import { describe, it, expect } from "vitest";
import { PermissionManager, ALL_PERMISSIONS } from "../../../src/core/security/permissions.js";

describe("PermissionManager", () => {
  const pm = new PermissionManager();

  it("admin has all permissions", () => {
    const result = pm.checkAll("admin", ["chat", "tools", "admin", "shell"]);
    expect(result.allowed).toBe(true);
  });

  it("user has basic permissions but not admin", () => {
    expect(pm.hasPermission("user", "chat").allowed).toBe(true);
    expect(pm.hasPermission("user", "tools").allowed).toBe(true);
    expect(pm.hasPermission("user", "canvas").allowed).toBe(true);
    expect(pm.hasPermission("user", "admin").allowed).toBe(false);
    expect(pm.hasPermission("user", "shell").allowed).toBe(false);
  });

  it("guest only has chat", () => {
    expect(pm.hasPermission("guest", "chat").allowed).toBe(true);
    expect(pm.hasPermission("guest", "tools").allowed).toBe(false);
    expect(pm.hasPermission("guest", "admin").allowed).toBe(false);
  });

  it("checkAll fails if any permission missing", () => {
    const result = pm.checkAll("user", ["chat", "admin"]);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("admin");
  });

  it("getPermissions returns array", () => {
    const perms = pm.getPermissions("user");
    expect(perms).toContain("chat");
    expect(perms).toContain("tools");
  });

  it("ALL_PERMISSIONS has 13 entries", () => {
    expect(ALL_PERMISSIONS.length).toBe(13);
  });

  it("user-level overrides add permission", () => {
    pm.setUserOverrides("user1", ["admin"], []);
    expect(pm.hasPermission("user", "admin", "user1").allowed).toBe(true);
    // Other user without override still has no admin
    expect(pm.hasPermission("user", "admin").allowed).toBe(false);
  });

  it("user-level overrides remove permission", () => {
    pm.setUserOverrides("user2", [], ["tools"]);
    expect(pm.hasPermission("user", "tools", "user2").allowed).toBe(false);
    expect(pm.hasPermission("user", "chat", "user2").allowed).toBe(true);
  });

  it("validateToolAccess maps tool names to permissions", () => {
    expect(pm.validateToolAccess("admin", "canvas_write").allowed).toBe(true);
    expect(pm.validateToolAccess("guest", "canvas_write").allowed).toBe(false);
    expect(pm.validateToolAccess("user", "spawn").allowed).toBe(true);
    expect(pm.validateToolAccess("user", "subagents").allowed).toBe(true);
    expect(pm.validateToolAccess("guest", "spawn").allowed).toBe(false);
    expect(pm.validateToolAccess("guest", "subagents").allowed).toBe(false);
  });

  it("spawn and subagents honor subagent-specific overrides", () => {
    pm.setUserOverrides("user-subagent-denied", [], ["subagent"]);

    expect(pm.validateToolAccess("user", "spawn", "user-subagent-denied").allowed).toBe(false);
    expect(pm.validateToolAccess("user", "subagents", "user-subagent-denied").allowed).toBe(false);
    expect(pm.validateToolAccess("user", "todo_read", "user-subagent-denied").allowed).toBe(true);
  });

  it("validateToolAccess defaults unknown tools to 'tools' permission", () => {
    expect(pm.validateToolAccess("user", "my_custom_tool").allowed).toBe(true);
    expect(pm.validateToolAccess("guest", "my_custom_tool").allowed).toBe(false);
  });
});
