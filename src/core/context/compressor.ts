/** Context compressor — five-step compression algorithm.
 *
 * Ported from Hermes context_compressor.py.
 * Steps:
 *   1. Tool output trimming (cheap, no LLM)
 *   2. Head/tail/middle zone partitioning
 *   3. LLM summary of middle zone
 *   4. Assembly of compressed message list
 *   5. Tool call pair sanitization
 */

import { ContextEngine } from "./engine.js";
import type {
  ContextMessage,
  CompressionResult,
  CompressionConfig,
} from "./types.js";
import { DEFAULT_COMPRESSION_CONFIG } from "./types.js";

const MIN_SUMMARY_CHARS = 2000;
const SUMMARY_RATIO = 0.20;
const SUMMARY_CHARS_CEILING = 12000;
const OLD_TOOL_OUTPUT_PLACEHOLDER =
  "[Old tool output cleared to save context space]";

// ── Token estimation helpers ──

function estimateTokens(text: string, charsPerToken: number): number {
  return Math.ceil(text.length / charsPerToken);
}

function messageTokens(msg: ContextMessage, charsPerToken: number): number {
  let total = 4; // role overhead
  if (msg.content) total += estimateTokens(msg.content, charsPerToken);
  if (msg.toolCalls) total += estimateTokens(msg.toolCalls, charsPerToken);
  return total;
}

function totalMessagesTokens(
  messages: ContextMessage[],
  charsPerToken: number,
): number {
  return messages.reduce((sum, m) => sum + messageTokens(m, charsPerToken), 0);
}

// ── Step 1: Tool output trimming ──

function trimToolOutputs(
  messages: ContextMessage[],
  charsPerToken: number,
  tokenBudget: number,
): ContextMessage[] {
  // Work backwards from the end to find protection boundary
  let protectedTokens = 0;
  let protectedIdx = messages.length;

  for (let i = messages.length - 1; i >= 0; i--) {
    const tokens = messageTokens(messages[i]!, charsPerToken);
    if (protectedTokens + tokens > tokenBudget) break;
    protectedTokens += tokens;
    protectedIdx = i;
  }

  // Trim tool outputs outside protected zone
  return messages.map((msg, idx) => {
    if (idx >= protectedIdx) return msg; // Protected
    if (msg.role === "tool" && msg.content && msg.content.length > 200) {
      return { ...msg, content: OLD_TOOL_OUTPUT_PLACEHOLDER };
    }
    return msg;
  });
}

// ── Step 2: Zone partitioning ──

interface Zones {
  head: ContextMessage[];
  middle: ContextMessage[];
  tail: ContextMessage[];
}

function partitionZones(
  messages: ContextMessage[],
  config: CompressionConfig,
): Zones {
  const head = messages.slice(0, config.protectFirstN);
  const remaining = messages.slice(config.protectFirstN);

  // Find tail cut point from the end
  const tailTokenBudget =
    config.contextLength * config.thresholdPercent * config.tailBudgetRatio;
  let tailTokens = 0;
  let tailCut = remaining.length;

  for (let i = remaining.length - 1; i >= 0; i--) {
    const tokens = messageTokens(
      remaining[i]!,
      config.charsPerToken,
    );
    const newTotal = tailTokens + tokens;

    // Allow 1.5x budget for single very long messages
    if (
      newTotal > tailTokenBudget * 1.5 &&
      (remaining.length - i) > config.minTailMessages
    ) {
      break;
    }
    tailTokens = newTotal;
    tailCut = i;

    // Enforce minimum tail messages
    if (remaining.length - tailCut >= config.minTailMessages) {
      // Continue until we exceed budget
    }
  }

  // Ensure minimum tail messages
  tailCut = Math.min(
    tailCut,
    remaining.length - config.minTailMessages,
  );
  tailCut = Math.max(0, tailCut);

  const middle = remaining.slice(0, tailCut);
  const tail = remaining.slice(tailCut);

  return { head, middle, tail };
}

// ── Step 3: LLM Summary (optional) ──

function formatMiddleForSummary(middle: ContextMessage[]): string {
  return middle
    .map((m) => `[${m.role}]: ${m.content ?? ""}`)
    .join("\n\n");
}

function computeSummaryBudget(
  middleTokens: number,
  contextLength: number,
  charsPerToken: number,
): number {
  const charBudget = Math.max(
    MIN_SUMMARY_CHARS,
    Math.min(
      middleTokens * charsPerToken * SUMMARY_RATIO,
      contextLength * charsPerToken * 0.05,
      SUMMARY_CHARS_CEILING,
    ),
  );
  return charBudget;
}

// ── Step 4: Assembly ──

function assembleCompressedMessages(
  head: ContextMessage[],
  tail: ContextMessage[],
  summaryText: string | null,
): ContextMessage[] {
  const result: ContextMessage[] = [...head];

  if (summaryText) {
    // Smart role selection to avoid consecutive same-role messages
    const lastHeadRole = head[head.length - 1]?.role;
    const firstTailRole = tail[0]?.role;

    if (lastHeadRole !== "assistant") {
      result.push({
        role: "assistant",
        content: `<context-summary>\n${summaryText}\n</context-summary>`,
      });
    } else if (firstTailRole !== "user") {
      result.push({
        role: "user",
        content: `<context-summary>\n${summaryText}\n</context-summary>`,
      });
    } else {
      // Both constraints conflict — merge summary into first tail message
      if (tail.length > 0) {
        result.push({
          ...tail[0]!,
          content: `<context-summary>\n${summaryText}\n</context-summary>\n\n---\n\n${tail[0]!.content ?? ""}`,
        });
        result.push(...tail.slice(1));
        return result;
      }
    }
  }

  result.push(...tail);
  return result;
}

// ── Step 5: Tool pair sanitization ──

function sanitizeToolPairs(messages: ContextMessage[]): ContextMessage[] {
  const toolCallIds = new Set<string>();
  const toolResultIds = new Set<string>();

  // First pass: collect all IDs
  for (const msg of messages) {
    if (msg.toolCalls) {
      // Parse tool call IDs from JSON string
      try {
        const calls = JSON.parse(msg.toolCalls) as Array<{ id: string }>;
        for (const call of calls) toolCallIds.add(call.id);
      } catch {
        // Non-JSON tool calls, skip
      }
    }
    if (msg.toolCallId) {
      toolResultIds.add(msg.toolCallId);
    }
  }

  // Second pass: filter
  return messages.filter((msg) => {
    // Keep non-tool messages
    if (!msg.toolCallId && !msg.toolCalls) return true;

    // Keep tool results that have matching calls
    if (msg.toolCallId) {
      return toolCallIds.has(msg.toolCallId);
    }

    // Keep tool calls
    return true;
  });
}

// ── Main Compressor class ──

export class ContextCompressor extends ContextEngine {
  private lastFailureTime = 0;
  private static readonly FAILURE_COOLDOWN_MS = 600_000; // 10 minutes

  async compress(
    messages: ContextMessage[],
    promptTokens: number,
    config: CompressionConfig = DEFAULT_COMPRESSION_CONFIG,
    summaryFn?: (text: string) => Promise<string>,
  ): Promise<CompressionResult> {
    const tokensBefore = promptTokens;

    // Handle empty messages
    if (messages.length === 0) {
      return { messages: [], compressed: false, tokensBefore: 0, tokensAfter: 0, summary: null };
    }

    // Step 1: Trim tool outputs
    const thresholdTokens = config.contextLength * config.thresholdPercent;
    let trimmed = trimToolOutputs(
      messages,
      config.charsPerToken,
      thresholdTokens,
    );

    // Check if trimming alone was enough
    let trimmedTokens = totalMessagesTokens(trimmed, config.charsPerToken);
    if (trimmedTokens <= thresholdTokens) {
      return {
        messages: sanitizeToolPairs(trimmed),
        compressed: true,
        tokensBefore,
        tokensAfter: trimmedTokens,
        summary: null,
      };
    }

    // Step 2: Partition into zones
    const { head, middle, tail } = partitionZones(trimmed, config);

    if (middle.length === 0) {
      // No middle to compress — just use head + tail
      const result = [...head, ...tail];
      const tokensAfter = totalMessagesTokens(result, config.charsPerToken);
      return {
        messages: sanitizeToolPairs(result),
        compressed: true,
        tokensBefore,
        tokensAfter,
        summary: null,
      };
    }

    // Step 3: Generate summary (if LLM available and not in cooldown)
    let summaryText: string | null = null;

    if (summaryFn && Date.now() - this.lastFailureTime > ContextCompressor.FAILURE_COOLDOWN_MS) {
      try {
        const middleText = formatMiddleForSummary(middle);
        const middleTokens = totalMessagesTokens(middle, config.charsPerToken);
        const budget = computeSummaryBudget(
          middleTokens,
          config.contextLength,
          config.charsPerToken,
        );

        const rawSummary = await summaryFn(middleText);
        // Truncate to budget
        summaryText =
          rawSummary.length > budget
            ? rawSummary.slice(0, budget) + "..."
            : rawSummary;
      } catch {
        this.lastFailureTime = Date.now();
        // Continue without summary
      }
    }

    // If no summary, just drop the middle zone
    if (!summaryText) {
      // Keep first and last message of middle as anchors
      const anchorMiddle =
        middle.length > 2
          ? [middle[0]!, middle[middle.length - 1]!]
          : middle;
      const result = [...head, ...anchorMiddle, ...tail];
      const tokensAfter = totalMessagesTokens(result, config.charsPerToken);
      return {
        messages: sanitizeToolPairs(result),
        compressed: true,
        tokensBefore,
        tokensAfter,
        summary: null,
      };
    }

    // Step 4 & 5: Assemble and sanitize
    const assembled = assembleCompressedMessages(head, tail, summaryText);
    const sanitized = sanitizeToolPairs(assembled);
    const tokensAfter = totalMessagesTokens(sanitized, config.charsPerToken);

    return {
      messages: sanitized,
      compressed: true,
      tokensBefore,
      tokensAfter,
      summary: summaryText,
    };
  }
}
