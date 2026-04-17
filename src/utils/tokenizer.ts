/** Rough token estimation — ported from Hermes model_metadata.py.
 *
 * Uses the 4-chars-per-token heuristic. Good enough for budget/context checks.
 * For precise counts, integrate tiktoken or the provider's tokenizer.
 */

/** Estimate tokens for a single string. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil((text.length + 3) / 4);
}

/** Estimate total tokens for a messages array. */
export function estimateMessagesTokens(
  messages: Array<{ role: string; content?: string }>,
): number {
  let total = 0;
  for (const msg of messages) {
    // Role overhead ~4 tokens per message
    total += 4;
    if (msg.content) total += estimateTokens(msg.content);
  }
  return total;
}

/** Estimate tokens for system prompt + tools schema. */
export function estimateRequestTokens(
  systemPrompt: string,
  tools?: Array<{ name: string; description?: string }>,
  messages?: Array<{ role: string; content?: string }>,
): number {
  let total = estimateTokens(systemPrompt);

  if (tools) {
    for (const tool of tools) {
      total += estimateTokens(tool.name);
      if (tool.description) total += estimateTokens(tool.description);
      // Schema overhead ~20 tokens per tool
      total += 20;
    }
  }

  if (messages) total += estimateMessagesTokens(messages);

  return total;
}
