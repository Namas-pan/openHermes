import { describe, it, expect } from "vitest";
import { classifyError, FailoverReason } from "../../../src/core/errors/classifier.js";

describe("Error Classifier", () => {
  // ── Level 1: Provider-specific patterns ──

  it("detects Anthropic thinking signature error", () => {
    const result = classifyError({
      statusCode: 400,
      errorMessage: "Invalid signature for thinking block",
      provider: "anthropic",
    });
    expect(result.reason).toBe(FailoverReason.ThinkingSignature);
    expect(result.retryable).toBe(true);
  });

  it("detects Anthropic long context tier limit", () => {
    const result = classifyError({
      statusCode: 429,
      errorMessage: "Extra usage for long context tier exceeded",
      provider: "anthropic",
    });
    expect(result.reason).toBe(FailoverReason.LongContextTier);
    expect(result.shouldCompress).toBe(true);
  });

  // ── Level 2: HTTP status code ──

  it("classifies 401 as auth", () => {
    const result = classifyError({
      statusCode: 401,
      errorMessage: "Invalid API key",
    });
    expect(result.reason).toBe(FailoverReason.Auth);
    expect(result.shouldRotateCredential).toBe(true);
  });

  it("classifies 403 with billing pattern as billing", () => {
    const result = classifyError({
      statusCode: 403,
      errorMessage: "Quota exceeded for this project",
    });
    expect(result.reason).toBe(FailoverReason.Billing);
  });

  it("classifies 403 without billing pattern as auth", () => {
    const result = classifyError({
      statusCode: 403,
      errorMessage: "Access denied",
    });
    expect(result.reason).toBe(FailoverReason.Auth);
  });

  it("classifies 404 with model keyword as model_not_found", () => {
    const result = classifyError({
      statusCode: 404,
      errorMessage: "Model gpt-5 does not exist",
    });
    expect(result.reason).toBe(FailoverReason.ModelNotFound);
    expect(result.shouldFallback).toBe(true);
  });

  it("classifies 413 as payload_too_large", () => {
    const result = classifyError({
      statusCode: 413,
      errorMessage: "Request body too large",
    });
    expect(result.reason).toBe(FailoverReason.PayloadTooLarge);
    expect(result.shouldCompress).toBe(true);
  });

  it("classifies 429 as rate_limit", () => {
    const result = classifyError({
      statusCode: 429,
      errorMessage: "Too many requests",
    });
    expect(result.reason).toBe(FailoverReason.RateLimit);
    expect(result.shouldRotateCredential).toBe(true);
  });

  it("classifies 400 with context overflow pattern", () => {
    const result = classifyError({
      statusCode: 400,
      errorMessage: "context_length_exceeded: maximum context length is 128000 tokens",
    });
    expect(result.reason).toBe(FailoverReason.ContextOverflow);
    expect(result.shouldCompress).toBe(true);
  });

  it("classifies 400 without context pattern as format_error", () => {
    const result = classifyError({
      statusCode: 400,
      errorMessage: "Invalid request format",
    });
    expect(result.reason).toBe(FailoverReason.FormatError);
    expect(result.retryable).toBe(false);
  });

  it("classifies 500 as server_error", () => {
    const result = classifyError({
      statusCode: 500,
      errorMessage: "Internal server error",
    });
    expect(result.reason).toBe(FailoverReason.ServerError);
  });

  it("classifies 502 as server_error", () => {
    const result = classifyError({
      statusCode: 502,
      errorMessage: "Bad gateway",
    });
    expect(result.reason).toBe(FailoverReason.ServerError);
  });

  it("classifies 503 as overloaded", () => {
    const result = classifyError({
      statusCode: 503,
      errorMessage: "Service temporarily overloaded",
    });
    expect(result.reason).toBe(FailoverReason.Overloaded);
  });

  // ── Level 3: Error code from response body ──

  it("detects resource_exhausted error code", () => {
    const result = classifyError({
      statusCode: 429,
      errorMessage: "Error",
      errorBody: { error: { code: "resource_exhausted" } },
    });
    expect(result.reason).toBe(FailoverReason.RateLimit);
  });

  it("detects insufficient_quota error code", () => {
    const result = classifyError({
      statusCode: 402,
      errorMessage: "Error",
      errorBody: { error: { code: "insufficient_quota" } },
    });
    expect(result.reason).toBe(FailoverReason.Billing);
  });

  // ── Level 4: Message pattern matching ──

  it("detects billing patterns in message", () => {
    const result = classifyError({
      statusCode: 0,
      errorMessage: "Your billing plan has been exceeded",
    });
    expect(result.reason).toBe(FailoverReason.Billing);
  });

  it("detects rate limit patterns in message", () => {
    const result = classifyError({
      statusCode: 0,
      errorMessage: "Rate limit exceeded, please slow down",
    });
    expect(result.reason).toBe(FailoverReason.RateLimit);
  });

  it("detects context overflow patterns in message", () => {
    const result = classifyError({
      statusCode: 0,
      errorMessage: "This model maximum context length is 128000 tokens",
    });
    expect(result.reason).toBe(FailoverReason.ContextOverflow);
  });

  // ── Level 5: 402 disambiguation ──

  it("disambiguates 402 with usage_limit as billing", () => {
    const result = classifyError({
      statusCode: 402,
      errorMessage: "Usage limit reached for your plan",
    });
    expect(result.reason).toBe(FailoverReason.Billing);
  });

  it("disambiguates 402 with transient signal as rate_limit", () => {
    const result = classifyError({
      statusCode: 402,
      errorMessage: "Payment required, please try again later",
    });
    expect(result.reason).toBe(FailoverReason.RateLimit);
  });

  it("disambiguates 402 without transient signal as billing", () => {
    const result = classifyError({
      statusCode: 402,
      errorMessage: "Payment required",
    });
    expect(result.reason).toBe(FailoverReason.Billing);
  });

  // ── Level 6: Disconnect inference ──

  it("infers context_overflow from disconnect + high token count", () => {
    const result = classifyError({
      statusCode: 0,
      errorMessage: "ECONNRESET: connection reset",
      errorBody: { promptTokens: 130000, contextLength: 200000 },
    });
    expect(result.reason).toBe(FailoverReason.ContextOverflow);
  });

  it("classifies disconnect without large session as timeout", () => {
    const result = classifyError({
      statusCode: 0,
      errorMessage: "ECONNRESET: connection reset",
    });
    expect(result.reason).toBe(FailoverReason.Timeout);
  });

  // ── Level 7: Fallback ──

  it("falls back to unknown for unrecognized errors", () => {
    const result = classifyError({
      statusCode: 0,
      errorMessage: "Something unexpected happened",
    });
    expect(result.reason).toBe(FailoverReason.Unknown);
    expect(result.retryable).toBe(true);
  });

  // ── Edge cases ──

  it("preserves provider and model in result", () => {
    const result = classifyError({
      statusCode: 429,
      errorMessage: "Rate limit",
      provider: "openai",
      model: "gpt-4o",
    });
    expect(result.provider).toBe("openai");
    expect(result.model).toBe("gpt-4o");
    expect(result.statusCode).toBe(429);
  });

  it("handles empty error message", () => {
    const result = classifyError({
      statusCode: 500,
      errorMessage: "",
    });
    expect(result.reason).toBe(FailoverReason.ServerError);
  });
});
