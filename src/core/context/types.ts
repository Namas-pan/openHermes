/** Context engine types. */

export interface ContextMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCallId?: string;
  toolCalls?: string;
  toolName?: string;
}

export interface CompressionResult {
  /** Compressed messages */
  messages: ContextMessage[];
  /** Whether compression was applied */
  compressed: boolean;
  /** Estimated tokens before compression */
  tokensBefore: number;
  /** Estimated tokens after compression */
  tokensAfter: number;
  /** Summary text that was generated (if any) */
  summary: string | null;
}

export interface CompressionConfig {
  /** Context length limit for the model */
  contextLength: number;
  /** Threshold percentage to trigger compression (default 0.50) */
  thresholdPercent: number;
  /** Number of messages to protect at the head (default 3) */
  protectFirstN: number;
  /** Minimum number of messages to protect at the tail (default 3) */
  minTailMessages: number;
  /** Ratio of threshold to allocate for tail protection (default 0.20) */
  tailBudgetRatio: number;
  /** Characters per token for rough estimation (default 4) */
  charsPerToken: number;
}

export const DEFAULT_COMPRESSION_CONFIG: CompressionConfig = {
  contextLength: 128000,
  thresholdPercent: 0.50,
  protectFirstN: 3,
  minTailMessages: 3,
  tailBudgetRatio: 0.20,
  charsPerToken: 4,
};

/** Summary prompt template for LLM-based compression. */
export const SUMMARY_PROMPT = `Summarize the following conversation segment concisely. Retain:
- Goal: What the user wants to accomplish
- Constraints: Any requirements or limitations
- Progress: What's been done, what's in progress, what's blocked
- Key Decisions: Important choices made
- Resolved Questions: Questions that have been answered
- Pending User Asks: Unresolved requests
- Relevant Files: Files discussed or modified
- Critical Context: Information essential for continuity
- Tools & Patterns: Tools used and patterns established

Conversation to summarize:`;
