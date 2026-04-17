/** Request context — carries identity and surface information through the system.
 *
 * Every request that enters the system (from panel, CLI, channel, webhook, or internal)
 * gets a RequestContext that determines tool visibility and permission scope.
 */

/** The surface that originated this request. */
export type RequestSurface =
  | "panel"    // Web control panel (operator-trusted)
  | "cli"      // CLI invocation (operator-trusted)
  | "channel"  // Platform channel (Telegram, Discord, etc.)
  | "webhook"  // External webhook
  | "internal"; // Internal system (cron, learning loop)

/** The resolved role of the caller. */
export type ResolvedRole = "admin" | "user" | "guest";

/** RequestContext carries identity + surface information through the system. */
export interface RequestContext {
  /** Which surface originated this request. */
  surface: RequestSurface;

  /** Resolved role of the caller (from auth, pairing, or default). */
  role: ResolvedRole;

  /** Optional user identifier (from pairing or auth). */
  userId?: string;

  /** Optional channel identifier (when surface is "channel"). */
  channelId?: string;

  /** Session ID, if available. */
  sessionId?: string;

  /** Model override, if specified by the caller. */
  model?: string;

  /** Whether the request is from a trusted operator context (panel/cli/internal). */
  readonly isTrusted: boolean;
}

/** Determine the default role for a given surface. */
function determineDefaultRole(surface: RequestSurface): ResolvedRole {
  switch (surface) {
    case "panel":
    case "cli":
    case "internal":
      return "admin";
    case "channel":
    case "webhook":
      return "user";
    default:
      return "guest";
  }
}

/** Create a RequestContext from request parameters.
 *
 * When `role` is not provided, it is inferred from `surface`:
 *   - panel/cli/internal → admin
 *   - channel/webhook → user
 *
 * `isTrusted` is always derived: panel, cli, and internal surfaces are trusted.
 */
export function createRequestContext(params: {
  surface?: RequestSurface;
  role?: ResolvedRole;
  userId?: string;
  channelId?: string;
  sessionId?: string;
  model?: string;
}): RequestContext {
  const surface = params.surface ?? "panel";
  const role = params.role ?? determineDefaultRole(surface);
  return {
    surface,
    role,
    userId: params.userId,
    channelId: params.channelId,
    sessionId: params.sessionId,
    model: params.model,
    get isTrusted(): boolean {
      return surface === "panel" || surface === "cli" || surface === "internal";
    },
  };
}

/** Create a default RequestContext for internal/system use. */
export function createInternalContext(): RequestContext {
  return {
    surface: "internal",
    role: "admin",
    get isTrusted(): boolean {
      return true;
    },
  };
}
