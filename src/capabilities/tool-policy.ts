/** Tool policy — three-tier tool classification and visibility rules.
 *
 * Tools are categorized into three tiers:
 *   core     — Always visible to all authenticated callers (non-guest).
 *   operator — Shell/file/admin-level access; only on trusted surfaces.
 *   surface  — Tied to specific UI or channel capabilities.
 *
 * Visibility is computed from tier + request context, independent of surface
 * exclusion logic (see surface-policy.ts).
 */

export type ToolTier = "core" | "operator" | "surface";

/** Static tier assignment for every known tool. */
const TOOL_TIERS: Record<string, ToolTier> = {
  // ── Core: always available to non-guest users ──
  echo:              "core",
  todo_write:        "core",
  todo_read:         "core",
  web_search:        "core",
  web_fetch:         "core",
  update_plan:       "core",
  session_status:    "core",
  sessions_yield:    "core",
  feedback:          "core",
  apply_patch:       "core",

  // ── Operator: shell/file/admin-level access ──
  exec:              "operator",
  file_read:         "operator",
  file_write:        "operator",
  file_edit:         "operator",
  list_dir:          "operator",
  process:           "operator",
  config:            "operator",
  devices:           "operator",

  // ── Surface: tied to specific UI or channel capabilities ──
  canvas_write:      "surface",
  message:           "surface",
  browser:           "surface",
  sessions_list:     "surface",
  sessions_history:  "surface",
  sessions_send:     "surface",
  sessions_spawn:    "surface",
  subagents:         "surface",
  memory_search:     "surface",
  memory_get:        "surface",
  memory_write:      "surface",
  cron:              "surface",
  agents_list:       "surface",
};

/** Get the tier for a tool name. Unknown tools default to "core". */
export function getToolTier(toolName: string): ToolTier {
  return TOOL_TIERS[toolName] ?? "core";
}

/** Check whether a tool is visible given a request context.
 *
 *  - core tools:     visible if role ≠ "guest"
 *  - operator tools: visible only on trusted surfaces (panel/cli/internal)
 *                    AND role ≠ "guest"
 *  - surface tools:  visible if role ≠ "guest" AND surface ≠ "webhook"
 */
export function isToolVisible(
  toolName: string,
  context: { surface: string; role: string; isTrusted: boolean },
): boolean {
  const tier = getToolTier(toolName);

  switch (tier) {
    case "core":
      return context.role !== "guest";

    case "operator":
      return context.isTrusted && context.role !== "guest";

    case "surface":
      if (context.surface === "webhook") return false;
      return context.role !== "guest";

    default:
      return false;
  }
}

/** Filter a list of tool names to only those visible in the given context. */
export function filterVisibleTools(
  toolNames: string[],
  context: { surface: string; role: string; isTrusted: boolean },
): string[] {
  return toolNames.filter((name) => isToolVisible(name, context));
}
