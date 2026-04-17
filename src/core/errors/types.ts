/** Error classification types — ported from Hermes error_classifier.py.
 *
 * 15 failover reasons with structured recovery hints.
 * 7-level classification pipeline for maximum accuracy.
 */

/** Why the API call failed — determines recovery strategy. */
export enum FailoverReason {
  /** Transient auth failure (401/403) — rotate credential */
  Auth = "auth",
  /** Permanent auth failure even after refresh — abort */
  AuthPermanent = "auth_permanent",
  /** Billing/quota exhausted (402) — rotate immediately */
  Billing = "billing",
  /** Rate limited (429) — backoff then rotate */
  RateLimit = "rate_limit",
  /** Service overloaded (503/529) — backoff retry */
  Overloaded = "overloaded",
  /** Internal server error (500/502) — retry */
  ServerError = "server_error",
  /** Connection timeout — rebuild client and retry */
  Timeout = "timeout",
  /** Context too long — compress, not a failover */
  ContextOverflow = "context_overflow",
  /** Request body too large (413) — compress */
  PayloadTooLarge = "payload_too_large",
  /** Model not found (404) — fallback to other model */
  ModelNotFound = "model_not_found",
  /** Bad request format (400) — abort or strip and retry */
  FormatError = "format_error",
  /** Anthropic thinking block signature invalid — retry */
  ThinkingSignature = "thinking_signature",
  /** Anthropic long context tier limit — compress + retry */
  LongContextTier = "long_context_tier",
  /** Unknown/unclassified — backoff retry */
  Unknown = "unknown",
}

export interface ClassifyInput {
  /** HTTP status code (0 if no response) */
  statusCode: number;
  /** Error message string */
  errorMessage: string;
  /** Provider name (openai, anthropic, google, etc.) */
  provider?: string;
  /** Model ID */
  model?: string;
  /** Raw error body from the API response */
  errorBody?: Record<string, unknown>;
}

export interface ClassifiedError {
  reason: FailoverReason;
  statusCode: number;
  provider?: string;
  model?: string;
  message: string;
  /** Can this be retried automatically? */
  retryable: boolean;
  /** Should we compress context before retrying? */
  shouldCompress: boolean;
  /** Should we rotate to a different credential? */
  shouldRotateCredential: boolean;
  /** Should we fallback to a different model/provider? */
  shouldFallback: boolean;
}
