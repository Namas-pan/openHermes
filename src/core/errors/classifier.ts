/** Error classifier — ported from Hermes error_classifier.py.
 *
 * 7-level classification pipeline:
 *   1. Provider-specific patterns (thinking_signature, long_context_tier)
 *   2. HTTP status code classification
 *   3. Error code matching from response body
 *   4. Message text pattern matching
 *   5. 402 disambiguation (billing vs rate_limit)
 *   6. Server disconnect + large session inference
 *   7. Fallback to unknown
 */

import {
  FailoverReason,
  type ClassifyInput,
  type ClassifiedError,
} from "./types.js";

// ── Pattern constants ──

const BILLING_PATTERNS = [
  "billing",
  "quota",
  "exceeded",
  "exhausted",
  "insufficient",
  "payment",
  "credit",
  "balance",
  "plan",
  "limit reached",
  "usage limit",
  "capacity",
  "tier",
];

const RATE_LIMIT_PATTERNS = [
  "rate limit",
  "rate_limit",
  "ratelimit",
  "too many requests",
  "throttl",
  "slow down",
  "requests per",
  "rpm",
  "tpm",
  "tokens per minute",
  "capacity limit",
];

const CONTEXT_OVERFLOW_PATTERNS = [
  "context_length_exceeded",
  "context length",
  "maximum context",
  "too many tokens",
  "token limit",
  "reduce the length",
  "input is too long",
  "prompt is too long",
  "exceeds the maximum",
  "request too large",
  "max_tokens",
];

const TRANSIENT_PATTERNS = [
  "try again",
  "resets at",
  "retry",
  "temporarily",
  "back off",
  "slow",
  "wait",
  "cooldown",
  "please retry",
  "reconnect",
];

const USAGE_LIMIT_PATTERNS = [
  "usage limit",
  "quota exceeded",
  "capacity",
  "plan limit",
  "billing limit",
];

const SERVER_DISCONNECT_PATTERNS = [
  "econnreset",
  "econnrefused",
  "socket hang up",
  "connection reset",
  "connection refused",
  "network error",
  "fetch failed",
  "aborted",
  "epipe",
  "etimedout",
];

// ── Recovery strategy map ──

const RECOVERY_HINTS: Record<
  FailoverReason,
  { retryable: boolean; shouldCompress: boolean; shouldRotateCredential: boolean; shouldFallback: boolean }
> = {
  [FailoverReason.Auth]: { retryable: true, shouldCompress: false, shouldRotateCredential: true, shouldFallback: false },
  [FailoverReason.AuthPermanent]: { retryable: false, shouldCompress: false, shouldRotateCredential: false, shouldFallback: false },
  [FailoverReason.Billing]: { retryable: true, shouldCompress: false, shouldRotateCredential: true, shouldFallback: false },
  [FailoverReason.RateLimit]: { retryable: true, shouldCompress: false, shouldRotateCredential: true, shouldFallback: false },
  [FailoverReason.Overloaded]: { retryable: true, shouldCompress: false, shouldRotateCredential: false, shouldFallback: false },
  [FailoverReason.ServerError]: { retryable: true, shouldCompress: false, shouldRotateCredential: false, shouldFallback: false },
  [FailoverReason.Timeout]: { retryable: true, shouldCompress: false, shouldRotateCredential: false, shouldFallback: false },
  [FailoverReason.ContextOverflow]: { retryable: true, shouldCompress: true, shouldRotateCredential: false, shouldFallback: false },
  [FailoverReason.PayloadTooLarge]: { retryable: true, shouldCompress: true, shouldRotateCredential: false, shouldFallback: false },
  [FailoverReason.ModelNotFound]: { retryable: true, shouldCompress: false, shouldRotateCredential: false, shouldFallback: true },
  [FailoverReason.FormatError]: { retryable: false, shouldCompress: false, shouldRotateCredential: false, shouldFallback: false },
  [FailoverReason.ThinkingSignature]: { retryable: true, shouldCompress: false, shouldRotateCredential: false, shouldFallback: false },
  [FailoverReason.LongContextTier]: { retryable: true, shouldCompress: true, shouldRotateCredential: false, shouldFallback: false },
  [FailoverReason.Unknown]: { retryable: true, shouldCompress: false, shouldRotateCredential: false, shouldFallback: false },
};

// ── Helper functions ──

function matchAny(text: string, patterns: string[]): boolean {
  const lower = text.toLowerCase();
  return patterns.some((p) => lower.includes(p));
}

function getErrorCode(body: Record<string, unknown> | undefined): string {
  if (!body) return "";
  const error = body.error as Record<string, unknown> | undefined;
  if (error && typeof error.code === "string") return error.code.toLowerCase();
  if (typeof body.code === "string") return (body.code as string).toLowerCase();
  return "";
}

function getErrorMessage(body: Record<string, unknown> | undefined): string {
  if (!body) return "";
  const error = body.error as Record<string, unknown> | undefined;
  if (error && typeof error.message === "string") return error.message;
  if (typeof body.message === "string") return body.message as string;
  return "";
}

// ── 7-Level classification pipeline ──

/** Level 1: Provider-specific patterns */
function checkProviderSpecific(input: ClassifyInput): FailoverReason | null {
  const msg = input.errorMessage.toLowerCase();
  const bodyMsg = getErrorMessage(input.errorBody).toLowerCase();

  // Anthropic thinking block signature error
  if (
    input.statusCode === 400 &&
    (msg.includes("signature") && msg.includes("thinking") ||
     bodyMsg.includes("signature") && bodyMsg.includes("thinking"))
  ) {
    return FailoverReason.ThinkingSignature;
  }

  // Anthropic long context tier
  if (
    input.statusCode === 429 &&
    (msg.includes("extra usage") && msg.includes("long context") ||
     bodyMsg.includes("extra usage") && bodyMsg.includes("long context"))
  ) {
    return FailoverReason.LongContextTier;
  }

  return null;
}

/** Level 2: HTTP status code classification */
function checkStatusCode(input: ClassifyInput): FailoverReason | null {
  switch (input.statusCode) {
    case 401:
      return FailoverReason.Auth;
    case 403: {
      const msg = input.errorMessage.toLowerCase();
      if (matchAny(msg, BILLING_PATTERNS)) return FailoverReason.Billing;
      return FailoverReason.Auth;
    }
    case 402:
      return null; // Disambiguated at level 5
    case 404: {
      const code = getErrorCode(input.errorBody);
      if (code === "model_not_found") return FailoverReason.ModelNotFound;
      const msg = input.errorMessage.toLowerCase();
      if (msg.includes("model")) return FailoverReason.ModelNotFound;
      return FailoverReason.FormatError;
    }
    case 413:
      return FailoverReason.PayloadTooLarge;
    case 429:
      return FailoverReason.RateLimit;
    case 400: {
      const msg = input.errorMessage.toLowerCase();
      const bodyMsg = getErrorMessage(input.errorBody).toLowerCase();
      const combined = `${msg} ${bodyMsg}`;
      if (matchAny(combined, CONTEXT_OVERFLOW_PATTERNS))
        return FailoverReason.ContextOverflow;
      if (matchAny(combined, ["model_not_found", "does not exist"]))
        return FailoverReason.ModelNotFound;
      return FailoverReason.FormatError;
    }
    case 500:
    case 502:
      return FailoverReason.ServerError;
    case 503:
    case 529:
      return FailoverReason.Overloaded;
    default:
      return null;
  }
}

/** Level 3: Error code from response body */
function checkErrorCode(input: ClassifyInput): FailoverReason | null {
  const code = getErrorCode(input.errorBody);
  if (!code) return null;

  if (code.includes("resource_exhausted")) return FailoverReason.RateLimit;
  if (code.includes("insufficient_quota")) return FailoverReason.Billing;
  if (code.includes("model_not_found")) return FailoverReason.ModelNotFound;
  if (code.includes("context_length")) return FailoverReason.ContextOverflow;
  if (code.includes("rate_limit")) return FailoverReason.RateLimit;
  if (code.includes("invalid_api_key")) return FailoverReason.Auth;
  if (code.includes("authentication")) return FailoverReason.Auth;

  return null;
}

/** Level 4: Message text pattern matching */
function checkMessagePatterns(input: ClassifyInput): FailoverReason | null {
  // Skip for 402 — handled by dedicated disambiguation at level 5
  if (input.statusCode === 402) return null;

  const msg = input.errorMessage.toLowerCase();
  const bodyMsg = getErrorMessage(input.errorBody).toLowerCase();
  const combined = `${msg} ${bodyMsg}`;

  // Rate limit checked before billing to avoid false matches like "rate limit exceeded"
  if (matchAny(combined, RATE_LIMIT_PATTERNS)) return FailoverReason.RateLimit;
  if (matchAny(combined, BILLING_PATTERNS)) return FailoverReason.Billing;
  if (matchAny(combined, CONTEXT_OVERFLOW_PATTERNS))
    return FailoverReason.ContextOverflow;

  return null;
}

/** Level 5: 402 disambiguation — billing vs rate_limit */
function disambiguate402(input: ClassifyInput): FailoverReason | null {
  if (input.statusCode !== 402) return null;

  const msg = input.errorMessage.toLowerCase();
  const bodyMsg = getErrorMessage(input.errorBody).toLowerCase();
  const combined = `${msg} ${bodyMsg}`;

  // Check for usage limit (true billing)
  if (matchAny(combined, USAGE_LIMIT_PATTERNS)) return FailoverReason.Billing;

  // Check for transient signals (treat as rate limit)
  if (matchAny(combined, TRANSIENT_PATTERNS)) return FailoverReason.RateLimit;

  // Default: billing
  return FailoverReason.Billing;
}

/** Level 6: Server disconnect + large session inference */
function checkDisconnect(input: ClassifyInput): FailoverReason | null {
  const msg = input.errorMessage.toLowerCase();
  if (!matchAny(msg, SERVER_DISCONNECT_PATTERNS)) return null;

  // If we have context info, infer overflow
  // (caller can set promptTokens / contextLength on input)
  const promptTokens =
    (input.errorBody?.promptTokens as number) ?? 0;
  const contextLength =
    (input.errorBody?.contextLength as number) ?? 0;

  if (contextLength > 0 && promptTokens > contextLength * 0.6) {
    return FailoverReason.ContextOverflow;
  }
  if (promptTokens > 120_000) {
    return FailoverReason.ContextOverflow;
  }

  return FailoverReason.Timeout;
}

/** Level 7: Fallback */
function fallback(): FailoverReason {
  return FailoverReason.Unknown;
}

// ── Main classify function ──

/** Classify an API error into a structured failover reason with recovery hints. */
export function classifyError(input: ClassifyInput): ClassifiedError {
  // Run 7-level pipeline in priority order
  const reason =
    checkProviderSpecific(input) ??
    checkStatusCode(input) ??
    checkErrorCode(input) ??
    checkMessagePatterns(input) ??
    disambiguate402(input) ??
    checkDisconnect(input) ??
    fallback();

  const hints = RECOVERY_HINTS[reason];

  return {
    reason,
    statusCode: input.statusCode,
    provider: input.provider,
    model: input.model,
    message: input.errorMessage,
    ...hints,
  };
}

// Re-export types
export { FailoverReason } from "./types.js";
export type { ClassifiedError, ClassifyInput } from "./types.js";
