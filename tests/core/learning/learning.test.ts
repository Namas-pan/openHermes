import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { DatabaseManager } from "../../../src/core/persistence/database.js";
import { LearningLoop } from "../../../src/core/learning/loop.js";
import { FeedbackCollector } from "../../../src/core/learning/feedback.js";
import { KnowledgeExtractor } from "../../../src/core/learning/knowledge.js";
import { QualityEvaluator } from "../../../src/core/learning/evaluator.js";

describe("Self-Learning System", () => {
  let dm: DatabaseManager;
  let loop: LearningLoop;

  beforeAll(async () => {
    dm = new DatabaseManager();
    await dm.init();
    loop = new LearningLoop(dm.getDb());
  });

  afterAll(() => {
    dm.close();
  });

  describe("FeedbackCollector", () => {
    it("records explicit feedback", () => {
      const fb = loop.feedback.record("s1", {
        type: "explicit",
        signal: "positive",
        rating: 5,
        comment: "Great response",
      });
      expect(fb.id).toMatch(/^fb_/);
      expect(fb.signal).toBe("positive");
      expect(fb.rating).toBe(5);
    });

    it("records negative feedback", () => {
      const fb = loop.feedback.record("s1", {
        type: "explicit",
        signal: "negative",
        rating: 2,
      });
      expect(fb.signal).toBe("negative");
    });

    it("detects implicit feedback", () => {
      const fb = loop.feedback.detectImplicit("s1", "re-send", { originalQuery: "test" });
      expect(fb).not.toBeNull();
      expect(fb!.type).toBe("implicit");
      expect(fb!.signal).toBe("negative");
    });

    it("detects positive implicit signal (copy)", () => {
      const fb = loop.feedback.detectImplicit("s1", "copy");
      expect(fb!.signal).toBe("positive");
    });

    it("retrieves session feedback", () => {
      loop.feedback.record("s2", { type: "explicit", signal: "neutral" });
      const feedback = loop.feedback.getSessionFeedback("s1");
      expect(feedback.length).toBeGreaterThanOrEqual(2);
    });

    it("returns aggregate stats", () => {
      const stats = loop.feedback.getStats();
      expect(stats.total).toBeGreaterThanOrEqual(3);
      expect(stats.positive).toBeGreaterThanOrEqual(1);
      expect(stats.negative).toBeGreaterThanOrEqual(1);
    });
  });

  describe("KnowledgeExtractor", () => {
    it("extracts tool usage patterns", () => {
      const entries = loop.knowledge.extractFromSession("s_learn_1", [
        { role: "user", content: "search for X", toolCalls: [{ function: { name: "web_search" } }] },
        { role: "assistant", content: "Found results" },
        { role: "user", content: "search for Y", toolCalls: [{ function: { name: "web_search" } }] },
        { role: "assistant", content: "Results for Y" },
        { role: "user", content: "search for Z", toolCalls: [{ function: { name: "web_search" } }] },
      ]);
      expect(entries.length).toBeGreaterThanOrEqual(1);
      const toolPattern = entries.find(e => e.category === "tool-pattern");
      expect(toolPattern).toBeDefined();
      expect(toolPattern!.content).toContain("web_search");
    });

    it("extracts failure patterns", () => {
      const entries = loop.knowledge.extractFromSession("s_learn_2", [
        { role: "user", content: "do something" },
        { role: "assistant", content: "Error: failed to connect to database" },
      ]);
      const failure = entries.find(e => e.category === "failure-pattern");
      expect(failure).toBeDefined();
      expect(failure!.content).toContain("Error pattern");
    });

    it("extracts user preferences", () => {
      const entries = loop.knowledge.extractFromSession("s_learn_3", [
        { role: "user", content: "I prefer concise answers without code examples" },
      ]);
      const pref = entries.find(e => e.category === "user-preference");
      expect(pref).toBeDefined();
    });

    it("extracts workflow patterns", () => {
      const entries = loop.knowledge.extractFromSession("s_learn_4", [
        { role: "user", content: "analyze this", toolCalls: [{ function: { name: "read_file" } }] },
        { role: "assistant", content: "Read file" },
        { role: "user", content: "now search", toolCalls: [{ function: { name: "search" } }] },
        { role: "assistant", content: "Results" },
        { role: "user", content: "summarize", toolCalls: [{ function: { name: "write_file" } }] },
      ]);
      const workflow = entries.find(e => e.category === "workflow");
      expect(workflow).toBeDefined();
      expect(workflow!.content).toContain("→");
    });

    it("builds prompt section from knowledge", () => {
      loop.knowledge.extractFromSession("s_learn_5", [
        { role: "user", content: "I prefer responses in Chinese" },
      ]);
      const section = loop.knowledge.buildPromptSection(0.0, 50);
      expect(section).toContain("Learned Knowledge");
    });

    it("searches knowledge by content", () => {
      const results = loop.knowledge.search("web_search");
      expect(results.length).toBeGreaterThanOrEqual(1);
    });

    it("gets knowledge by category", () => {
      const entries = loop.knowledge.getByCategory("tool-pattern");
      expect(entries.length).toBeGreaterThanOrEqual(1);
    });

    it("increases confidence on repeated patterns", () => {
      // Insert same knowledge via upsert directly (same content triggers merge)
      const entry1 = loop.knowledge.upsert("tool-pattern", "test-domain", "unique_test_pattern_abc", 0.5, "s_1");
      expect(entry1.occurrenceCount).toBe(1);
      const entry2 = loop.knowledge.upsert("tool-pattern", "test-domain", "unique_test_pattern_abc", 0.5, "s_2");
      expect(entry2.occurrenceCount).toBeGreaterThanOrEqual(2);
      expect(entry2.confidence).toBeGreaterThan(entry1.confidence);
    });
  });

  describe("QualityEvaluator", () => {
    it("evaluates a high-quality session", () => {
      const score = loop.evaluator.evaluate({
        id: "s_good",
        messageCount: 5,
        toolCallCount: 1,
        endReason: "stop",
        inputTokens: 500,
        outputTokens: 1000,
        hasPositiveFeedback: true,
      });
      expect(score.overall).toBeGreaterThan(0.6);
      expect(score.completion).toBe(1.0);
      expect(score.issues).toHaveLength(0);
    });

    it("evaluates a low-quality session", () => {
      const score = loop.evaluator.evaluate({
        id: "s_bad",
        messageCount: 20,
        toolCallCount: 30,
        endReason: "max_turns",
        inputTokens: 50000,
        outputTokens: 80000,
        hasNegativeFeedback: true,
      });
      expect(score.overall).toBeLessThan(0.5);
      expect(score.issues.length).toBeGreaterThan(0);
    });

    it("retrieves saved score", () => {
      loop.evaluator.evaluate({ id: "s_retrieve", messageCount: 3, toolCallCount: 0, endReason: "stop", inputTokens: 100, outputTokens: 200 });
      const score = loop.evaluator.getScore("s_retrieve");
      expect(score).not.toBeNull();
      expect(score!.sessionId).toBe("s_retrieve");
    });

    it("finds low quality sessions", () => {
      loop.evaluator.evaluate({ id: "s_low_1", messageCount: 50, toolCallCount: 100, endReason: "error", inputTokens: 200000, outputTokens: 200000, hasNegativeFeedback: true });
      const low = loop.evaluator.getLowQualitySessions(0.5);
      expect(low.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("LearningLoop", () => {
    it("runs a full learning cycle", () => {
      const report = loop.runCycle([
        {
          id: "s_cycle_1",
          messageCount: 4,
          toolCallCount: 1,
          endReason: "stop",
          inputTokens: 500,
          outputTokens: 800,
          messages: [
            { role: "user", content: "I prefer short answers" },
            { role: "assistant", content: "Sure!" },
            { role: "user", content: "search for test", toolCalls: [{ function: { name: "search" } }] },
            { role: "assistant", content: "Found it" },
          ],
        },
        {
          id: "s_cycle_2",
          messageCount: 15,
          toolCallCount: 20,
          endReason: "max_turns",
          inputTokens: 30000,
          outputTokens: 40000,
          messages: [
            { role: "user", content: "complex task" },
            { role: "assistant", content: "Error: timeout" },
          ],
        },
      ]);

      expect(report.sessionsAnalyzed).toBe(2);
      expect(report.knowledgeExtracted).toBeGreaterThanOrEqual(0);
      expect(report.topIssues.length).toBeGreaterThan(0);
    });

    it("returns learning stats", () => {
      const stats = loop.getStats();
      expect(stats.totalKnowledge).toBeGreaterThanOrEqual(0);
      expect(stats.totalFeedback).toBeGreaterThanOrEqual(0);
    });
  });
});
