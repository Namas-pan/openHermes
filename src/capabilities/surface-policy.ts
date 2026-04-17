/** Surface policy — per-surface tool exclusions based on feature applicability.
 *
 * This is separate from tier-based visibility (tool-policy.ts):
 *   - Tier visibility = trust + permission concern
 *   - Surface exclusion = feature applicability concern (e.g. no canvas in CLI)
 *
 * Applied AFTER tier-based visibility in the resolution pipeline.
 */

import type { RequestSurface } from "./context.js";

/** Tools that do not make sense for a given surface. */
const SURFACE_EXCLUSIONS: Record<RequestSurface, string[]> = {
  panel:    [],  // Panel gets everything visible by tier
  cli:      ["canvas_write", "browser"],  // No canvas/browser in CLI
  channel:  ["canvas_write", "browser", "cron", "devices", "config"],
  webhook:  ["canvas_write", "browser", "cron", "devices", "config", "sessions_spawn"],
  internal: [],  // Internal gets everything
};

/** Get tools excluded for a specific surface. */
export function getSurfaceExclusions(surface: RequestSurface): string[] {
  return SURFACE_EXCLUSIONS[surface] ?? [];
}

/** Check if a tool is excluded for a given surface. */
export function isToolExcludedBySurface(toolName: string, surface: RequestSurface): boolean {
  return getSurfaceExclusions(surface).includes(toolName);
}
