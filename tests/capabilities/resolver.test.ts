import { describe, it, expect } from "vitest";
import { CapabilityResolver } from "../../src/capabilities/resolver.js";
import { ToolRegistry } from "../../src/agent/tool-registry.js";
import type { ToolHandler } from "../../src/agent/tool-registry.js";
import { PermissionManager } from "../../src/core/security/permissions.js";
import { createRequestContext, createInternalContext } from "../../src/capabilities/context.js";

/** Helper: create a minimal mock tool handler. */
function mockTool(name: string): ToolHandler {
  return {
    definition: {
      name,
      description: `Mock ${name} tool`,
      parameters: { type: "object", properties: {} },
    },
    async execute() { return "{}"; },
  };
}

describe("CapabilityResolver", () => {
  function setupResolver(): { resolver: CapabilityResolver; registry: ToolRegistry; pm: PermissionManager } {
    const registry = new ToolRegistry();
    const pm = new PermissionManager();

    // Register tools from all three tiers
    // Core
    registry.register(mockTool("echo"));
    registry.register(mockTool("todo_write"));
    registry.register(mockTool("web_search"));
    registry.register(mockTool("apply_patch"));
    registry.register(mockTool("feedback"));
    // Operator
    registry.register(mockTool("exec"));
    registry.register(mockTool("file_read"));
    registry.register(mockTool("file_write"));
    registry.register(mockTool("process"));
    registry.register(mockTool("config"));
    registry.register(mockTool("devices"));
    // Surface
    registry.register(mockTool("canvas_write"));
    registry.register(mockTool("browser"));
    registry.register(mockTool("cron"));
    registry.register(mockTool("sessions_spawn"));
    registry.register(mockTool("message"));
    registry.register(mockTool("memory_write"));

    const resolver = new CapabilityResolver({ toolRegistry: registry, permissionManager: pm });
    return { resolver, registry, pm };
  }

  describe("panel/admin context", () => {
    it("resolves all tools for admin on panel", () => {
      const { resolver } = setupResolver();
      const ctx = createRequestContext({ surface: "panel" });
      const resolved = resolver.resolve(ctx);

      // All registered tools should be visible (admin has all permissions, panel has no exclusions)
      expect(resolved.visibleToolNames.length).toBe(17);
      expect(resolved.excludedByTier).toEqual([]);
      expect(resolved.excludedBySurface).toEqual([]);
      expect(resolved.excludedByPermission).toEqual([]);
    });
  });

  describe("channel/user context", () => {
    it("excludes operator tools and surface-excluded tools", () => {
      const { resolver } = setupResolver();
      const ctx = createRequestContext({ surface: "channel" });
      const resolved = resolver.resolve(ctx);

      // Operator tools excluded by tier (not trusted)
      expect(resolved.excludedByTier).toContain("exec");
      expect(resolved.excludedByTier).toContain("file_read");
      expect(resolved.excludedByTier).toContain("config");
      expect(resolved.excludedByTier).toContain("devices");
      expect(resolved.excludedByTier).toContain("process");

      // Surface-excluded tools for channel (only surface-tier tools that passed tier check)
      expect(resolved.excludedBySurface).toContain("canvas_write");
      expect(resolved.excludedBySurface).toContain("browser");
      expect(resolved.excludedBySurface).toContain("cron");

      // Core tools still visible
      expect(resolved.visibleToolNames).toContain("echo");
      expect(resolved.visibleToolNames).toContain("web_search");
      // apply_patch is core tier but needs "file" permission which user lacks
      expect(resolved.excludedByPermission).toContain("apply_patch");
    });
  });

  describe("webhook/user context", () => {
    it("has the most restricted tool set", () => {
      const { resolver } = setupResolver();
      const ctx = createRequestContext({ surface: "webhook" });
      const resolved = resolver.resolve(ctx);

      // Operator tools excluded by tier
      expect(resolved.excludedByTier).toContain("exec");
      expect(resolved.excludedByTier).toContain("file_read");

      // Surface-tier tools also excluded by tier (webhook blocks all surface tools)
      expect(resolved.excludedByTier).toContain("canvas_write");
      expect(resolved.excludedByTier).toContain("browser");

      // Only core tools remain
      expect(resolved.visibleToolNames).toContain("echo");
      expect(resolved.visibleToolNames).toContain("web_search");
    });
  });

  describe("webhook/guest context", () => {
    it("resolves to no tools for guest", () => {
      const { resolver } = setupResolver();
      const ctx = createRequestContext({ surface: "webhook", role: "guest" });
      const resolved = resolver.resolve(ctx);

      // Guest sees no tools
      expect(resolved.visibleToolNames).toEqual([]);
      expect(resolved.excludedByTier.length).toBeGreaterThan(0);
    });
  });

  describe("internal/admin context", () => {
    it("resolves all tools for internal context", () => {
      const { resolver } = setupResolver();
      const ctx = createInternalContext();
      const resolved = resolver.resolve(ctx);

      expect(resolved.visibleToolNames.length).toBe(17);
      expect(resolved.excludedByTier).toEqual([]);
      expect(resolved.excludedBySurface).toEqual([]);
    });
  });

  describe("resolveToRegistry", () => {
    it("returns a ToolRegistry with only resolved tools", () => {
      const { resolver } = setupResolver();
      const ctx = createRequestContext({ surface: "channel" });
      const scopedReg = resolver.resolveToRegistry(ctx);

      // Should not contain operator tools
      expect(scopedReg.get("exec")).toBeUndefined();
      expect(scopedReg.get("config")).toBeUndefined();

      // Should contain core tools
      expect(scopedReg.get("echo")).toBeDefined();
      expect(scopedReg.get("web_search")).toBeDefined();
    });

    it("preserves execution guards on the resolved registry", async () => {
      const registry = new ToolRegistry();
      registry.register(mockTool("echo"));
      registry.addGuard((toolName) => (toolName === "echo" ? "blocked" : null));

      const resolver = new CapabilityResolver({
        toolRegistry: registry,
        permissionManager: new PermissionManager(),
      });

      const scopedReg = resolver.resolveToRegistry(createRequestContext({ surface: "panel" }));
      const out = JSON.parse(await scopedReg.execute("echo", {}));
      expect(out).toEqual({ error: "Permission denied: blocked" });
    });
  });
});
