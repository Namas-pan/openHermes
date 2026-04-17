/** Capability resolver — computes the visible/usable tool set for a request.
 *
 * Three-step filtering pipeline:
 *   1. Tier-based visibility (core/operator/surface)
 *   2. Surface-based exclusion (feature applicability)
 *   3. RBAC permission check (PermissionManager)
 *
 * Stateless: each call to resolve() is independent.
 */

import { ToolRegistry } from "../agent/tool-registry.js";
import type { ToolHandler } from "../agent/tool-registry.js";
import type { PermissionManager } from "../core/security/permissions.js";
import type { RequestContext } from "./context.js";
import { isToolVisible } from "./tool-policy.js";
import { isToolExcludedBySurface } from "./surface-policy.js";

/** The resolved capability set for a given request. */
export interface ResolvedCapabilities {
  /** The request context used for resolution. */
  context: RequestContext;

  /** Tool names that are visible AND permitted. */
  visibleToolNames: string[];

  /** Tool handlers available for agent execution. */
  toolHandlers: Map<string, ToolHandler>;

  /** Tool names excluded by tier policy. */
  excludedByTier: string[];

  /** Tool names excluded by surface policy. */
  excludedBySurface: string[];

  /** Tool names excluded by permission check. */
  excludedByPermission: string[];
}

export interface CapabilityResolverDeps {
  /** The base tool registry containing all registered tools. */
  toolRegistry: ToolRegistry;
  /** Permission manager for access checks. */
  permissionManager: PermissionManager;
}

/** CapabilityResolver computes the visible/usable tool set for a request. */
export class CapabilityResolver {
  private toolRegistry: ToolRegistry;
  private permissionManager: PermissionManager;

  constructor(deps: CapabilityResolverDeps) {
    this.toolRegistry = deps.toolRegistry;
    this.permissionManager = deps.permissionManager;
  }

  /** Resolve capabilities for a given request context. */
  resolve(context: RequestContext, localRegistry?: ToolRegistry): ResolvedCapabilities {
    const source = localRegistry ?? this.toolRegistry;
    const allNames = source.listNames();
    const excludedByTier: string[] = [];
    const excludedBySurface: string[] = [];
    const excludedByPermission: string[] = [];
    const visibleToolNames: string[] = [];
    const toolHandlers = new Map<string, ToolHandler>();

    for (const name of allNames) {
      // Step 1: Tier-based visibility
      if (!isToolVisible(name, context)) {
        excludedByTier.push(name);
        continue;
      }

      // Step 2: Surface-based exclusion
      if (isToolExcludedBySurface(name, context.surface)) {
        excludedBySurface.push(name);
        continue;
      }

      // Step 3: Permission check (RBAC)
      const permCheck = this.permissionManager.validateToolAccess(
        context.role,
        name,
        context.userId,
      );
      if (!permCheck.allowed) {
        excludedByPermission.push(name);
        continue;
      }

      // Tool is visible and permitted
      const handler = source.get(name);
      if (handler) {
        visibleToolNames.push(name);
        toolHandlers.set(name, handler);
      }
    }

    return {
      context,
      visibleToolNames,
      toolHandlers,
      excludedByTier,
      excludedBySurface,
      excludedByPermission,
    };
  }

  /** Convenience: build a scoped ToolRegistry containing only resolved tools. */
  resolveToRegistry(context: RequestContext): ToolRegistry {
    const source = this.toolRegistry;
    const resolved = this.resolve(context);
    const registry = new ToolRegistry();

    source.copyGuardsTo(registry);

    for (const [, handler] of resolved.toolHandlers) {
      registry.register(handler);
    }

    return registry;
  }
}
