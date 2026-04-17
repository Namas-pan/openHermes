/** Credential pool types. */

export type RotationStrategy = "fill_first" | "round_robin" | "random" | "least_used";
export type AuthType = "api_key" | "oauth";

export interface PooledCredential {
  /** Unique identifier */
  id: string;
  /** Provider name */
  provider: string;
  /** Human-readable label */
  label: string;
  /** Authentication type */
  authType: AuthType;
  /** Priority (lower = higher priority) */
  priority: number;
  /** Source of this credential */
  source: string;
  /** API key or access token */
  accessToken: string;
  /** Refresh token (for OAuth) */
  refreshToken?: string;
  /** Base URL override */
  baseUrl?: string;
  /** Health status */
  status: CredentialStatus;
  /** Last status change timestamp */
  lastStatusAt: number;
  /** Last HTTP status code seen */
  lastErrorCode?: number;
  /** Last error reason */
  lastErrorReason?: string;
  /** Last error message */
  lastErrorMessage?: string;
  /** When the credential recovers from exhausted state */
  exhaustedUntil?: number;
  /** Total request count */
  requestCount: number;
  /** Extra metadata */
  extra?: Record<string, unknown>;
}

export type CredentialStatus = "ok" | "exhausted";

export interface CredentialPoolConfig {
  /** Rotation strategy */
  strategy: RotationStrategy;
  /** Max concurrent leases per credential */
  maxLeasesPerCredential: number;
  /** TTL for exhausted state (seconds) */
  exhaustedTtlSeconds: number;
}
