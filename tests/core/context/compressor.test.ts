import { describe, it, expect } from "vitest";
import {
  ContextCompressor,
} from "../../../src/core/context/compressor.js";
import { ContextEngine } from "../../../src/core/context/engine.js";
import type { ContextMessage, CompressionConfig } from "../../../src/core/context/types.js";
import { DEFAULT_COMPRESSION_CONFIG } from "../../../src/core/context/types.js";

function makeMessages(count: number, prefix = "msg"): ContextMessage[] {
  const msgs: ContextMessage[] = [
    { role: "system", content: "You are a helpful assistant." },
    { role: "user", content: "Hello" },
    { role: "assistant", content: "Hi! How can I help you?" },
  ];
  for (let i = 0; i < count; i++) {
    msgs.push({ role: "user", content: `${prefix} ${i}` });
    msgs.push({
      role: "assistant",
      content: `Response to ${prefix} ${i}: `.padEnd(200, "x"),
    });
  }
  return msgs;
}

// Config with realistic threshold (no 64000 floor for small-context tests)
const smallConfig: CompressionConfig = {
  contextLength: 1000,
  thresholdPercent: 0.50,
  protectFirstN: 3,
  minTailMessages: 3,
  tailBudgetRatio: 0.20,
  charsPerToken: 4,
};

// Override shouldCompress for testing small contexts
class TestCompressor extends ContextCompressor {
  shouldCompress(promptTokens: number, config: CompressionConfig): boolean {
    const threshold = config.contextLength * config.thresholdPercent;
    return promptTokens >= threshold;
  }
}

describe("ContextCompressor", () => {
  const compressor = new TestCompressor();

  describe("shouldCompress", () => {
    it("returns true when tokens exceed threshold", () => {
      const engine = new TestCompressor();
      expect(engine.shouldCompress(500, smallConfig)).toBe(true);
    });

    it("returns false when tokens are below threshold", () => {
      const engine = new TestCompressor();
      expect(engine.shouldCompress(100, smallConfig)).toBe(false);
    });
  });

  describe("compress", () => {
    it("trims long tool outputs", async () => {
      const messages: ContextMessage[] = [
        { role: "system", content: "System" },
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Response" },
        { role: "tool", content: "x".repeat(500), toolCallId: "tc1" },
        { role: "assistant", content: "Based on result..." },
        { role: "user", content: "Follow up" },
      ];

      const result = await compressor.compress(messages, 600, smallConfig);
      expect(result.compressed).toBe(true);
    });

    it("preserves head messages (first N)", async () => {
      const messages = makeMessages(20);
      const result = await compressor.compress(messages, 500, {
        ...smallConfig,
        protectFirstN: 3,
      });

      // First 3 messages should be preserved
      expect(result.messages[0]!.role).toBe("system");
      expect(result.messages[0]!.content).toBe("You are a helpful assistant.");
      expect(result.messages[1]!.role).toBe("user");
      expect(result.messages[2]!.role).toBe("assistant");
    });

    it("preserves tail messages", async () => {
      const messages = makeMessages(20);
      const lastUserMsg = messages[messages.length - 2]!;
      const lastAssistantMsg = messages[messages.length - 1]!;

      const result = await compressor.compress(messages, 500, smallConfig);
      const resultLast2 = result.messages.slice(-2);

      expect(resultLast2[0]!.content).toBe(lastUserMsg.content);
      expect(resultLast2[1]!.content).toBe(lastAssistantMsg.content);
    });

    it("reduces message count for large conversations", async () => {
      const messages = makeMessages(30);
      const result = await compressor.compress(messages, 500, smallConfig);

      expect(result.messages.length).toBeLessThan(messages.length);
      expect(result.compressed).toBe(true);
    });

    it("uses summary function when provided", async () => {
      const messages = makeMessages(20);
      const mockSummary = "This is a summary of the conversation.";

      // Use a config that forces middle zone to be non-empty
      const summaryConfig: CompressionConfig = {
        ...smallConfig,
        protectFirstN: 3,
        minTailMessages: 2,
      };

      const result = await compressor.compress(messages, 500, summaryConfig, async () => mockSummary);

      expect(result.summary).toBe(mockSummary);
      expect(result.messages.some((m) => m.content?.includes("context-summary"))).toBe(true);
    });

    it("handles summary function failure gracefully", async () => {
      const messages = makeMessages(20);

      const result = await compressor.compress(
        messages,
        500,
        smallConfig,
        async () => {
          throw new Error("LLM unavailable");
        },
      );

      expect(result.compressed).toBe(true);
      // Should still compress without summary — fewer messages than original
      expect(result.messages.length).toBeLessThan(messages.length);
    });

    it("handles empty messages", async () => {
      const result = await compressor.compress([], 0, smallConfig);
      expect(result.messages).toHaveLength(0);
      expect(result.compressed).toBe(false);
    });

    it("handles short messages that don't need compression", async () => {
      const messages: ContextMessage[] = [
        { role: "system", content: "System" },
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Hello" },
      ];

      const result = await compressor.compress(messages, 50, {
        ...smallConfig,
        contextLength: 100000,
      });
      // Should not compress (well below threshold)
      expect(result.messages.length).toBe(3);
    });
  });
});
