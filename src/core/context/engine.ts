/** Context engine — abstract base class for context management.
 *
 * Defines the lifecycle hooks for context manipulation,
 * inspired by Hermes ContextEngine.
 */

import type { ContextMessage, CompressionResult, CompressionConfig } from "./types.js";

export abstract class ContextEngine {
  /** Check if compression is needed based on token count. */
  shouldCompress(
    promptTokens: number,
    config: CompressionConfig,
  ): boolean {
    const thresholdTokens = Math.max(
      config.contextLength * config.thresholdPercent,
      64000,
    );
    return promptTokens >= thresholdTokens;
  }

  /** Compress messages to fit within context window. */
  abstract compress(
    messages: ContextMessage[],
    promptTokens: number,
    config: CompressionConfig,
    summaryFn?: (text: string) => Promise<string>,
  ): Promise<CompressionResult>;

  /** Called when a new session starts. */
  onSessionStart?(): void;

  /** Called after each API response. */
  updateFromResponse?(messages: ContextMessage[]): void;

  /** Called when a session ends. */
  onSessionEnd?(): void;
}
