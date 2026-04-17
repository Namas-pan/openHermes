import { describe, it, expect, beforeEach } from "vitest";
import { ABTestFramework } from "../../../src/core/learning/ab-testing.js";
import type { Experiment, ExperimentVariant, VariantStats } from "../../../src/core/learning/ab-testing.js";
import { DatabaseManager } from "../../../src/core/persistence/database.js";

describe("ABTestFramework", () => {
  let framework: ABTestFramework;

  beforeEach(async () => {
    const dm = new DatabaseManager();
    await dm.init();
    const db = dm.getDb();
    framework = new ABTestFramework(db);
  });

  describe("createExperiment", () => {
    it("creates an experiment with generated id and timestamps", () => {
      const exp = framework.createExperiment({
        name: "Test Experiment",
        skillName: "greeting",
        status: "draft",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "Hello" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "Hi there" },
        ],
        trafficSplit: [50, 50],
        minSampleSize: 30,
        optimizeFor: "satisfaction",
      });

      expect(exp.id).toMatch(/^exp_/);
      expect(exp.name).toBe("Test Experiment");
      expect(exp.status).toBe("draft");
      expect(exp.variants).toHaveLength(2);
      expect(exp.startedAt).toBeNull();
      expect(exp.endedAt).toBeNull();
      expect(exp.winnerId).toBeNull();
      expect(exp.createdAt).toBeGreaterThan(0);
    });

    it("throws if traffic split does not sum to 100", () => {
      expect(() =>
        framework.createExperiment({
          name: "Bad Split",
          skillName: "test",
          status: "draft",
          variants: [
            { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
            { id: "v2", label: "B", skillVersion: "2.0", prompt: "b" },
          ],
          trafficSplit: [30, 30],
          minSampleSize: 50,
          optimizeFor: "satisfaction",
        }),
      ).toThrow("sum to 100");
    });

    it("throws if traffic split length differs from variants", () => {
      expect(() =>
        framework.createExperiment({
          name: "Mismatch",
          skillName: "test",
          status: "draft",
          variants: [
            { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
          ],
          trafficSplit: [50, 50],
          minSampleSize: 50,
          optimizeFor: "satisfaction",
        }),
      ).toThrow("1 variants");
    });
  });

  describe("startExperiment / pauseExperiment", () => {
    it("starts a draft experiment", () => {
      const exp = framework.createExperiment({
        name: "Start Test",
        skillName: "test",
        status: "draft",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "b" },
        ],
        trafficSplit: [50, 50],
        minSampleSize: 10,
        optimizeFor: "satisfaction",
      });

      framework.startExperiment(exp.id);

      const loaded = framework.getExperiment(exp.id);
      expect(loaded!.status).toBe("running");
      expect(loaded!.startedAt).toBeGreaterThan(0);
    });

    it("pauses a running experiment", () => {
      const exp = framework.createExperiment({
        name: "Pause Test",
        skillName: "test",
        status: "draft",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "b" },
        ],
        trafficSplit: [50, 50],
        minSampleSize: 10,
        optimizeFor: "satisfaction",
      });

      framework.startExperiment(exp.id);
      framework.pauseExperiment(exp.id);

      const loaded = framework.getExperiment(exp.id);
      expect(loaded!.status).toBe("paused");
    });
  });

  describe("assignVariant", () => {
    it("returns null for non-running experiment", () => {
      const exp = framework.createExperiment({
        name: "Draft Assign",
        skillName: "test",
        status: "draft",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "b" },
        ],
        trafficSplit: [50, 50],
        minSampleSize: 10,
        optimizeFor: "satisfaction",
      });

      const variant = framework.assignVariant(exp.id);
      expect(variant).toBeNull();
    });

    it("assigns a variant for running experiment", () => {
      const exp = framework.createExperiment({
        name: "Assign Test",
        skillName: "test",
        status: "draft",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "b" },
        ],
        trafficSplit: [50, 50],
        minSampleSize: 10,
        optimizeFor: "satisfaction",
      });

      framework.startExperiment(exp.id);

      // Run multiple assignments — should always return one of the variants
      for (let i = 0; i < 50; i++) {
        const v = framework.assignVariant(exp.id);
        expect(v).not.toBeNull();
        expect(["v1", "v2"]).toContain(v!.id);
      }
    });

    it("respects 100/0 traffic split", () => {
      const exp = framework.createExperiment({
        name: "All A",
        skillName: "test",
        status: "draft",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "b" },
        ],
        trafficSplit: [100, 0],
        minSampleSize: 10,
        optimizeFor: "satisfaction",
      });

      framework.startExperiment(exp.id);

      for (let i = 0; i < 20; i++) {
        const v = framework.assignVariant(exp.id);
        expect(v!.id).toBe("v1");
      }
    });
  });

  describe("recordResult and getVariantStats", () => {
    it("records results and computes stats", () => {
      const exp = framework.createExperiment({
        name: "Stats Test",
        skillName: "test",
        status: "draft",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "b" },
        ],
        trafficSplit: [50, 50],
        minSampleSize: 5,
        optimizeFor: "satisfaction",
      });

      // Record results for variant A
      for (let i = 0; i < 10; i++) {
        framework.recordResult(exp.id, "v1", `s_${i}`, "satisfaction", 0.8);
        framework.recordResult(exp.id, "v1", `s_${i}`, "efficiency", 0.7);
        framework.recordResult(exp.id, "v1", `s_${i}`, "cost", 0.3);
      }

      // Record results for variant B (lower satisfaction)
      for (let i = 0; i < 10; i++) {
        framework.recordResult(exp.id, "v2", `s_${i}`, "satisfaction", 0.5);
        framework.recordResult(exp.id, "v2", `s_${i}`, "efficiency", 0.6);
        framework.recordResult(exp.id, "v2", `s_${i}`, "cost", 0.4);
      }

      const stats = framework.getVariantStats(exp.id);
      expect(stats).toHaveLength(2);

      const statA = stats.find(s => s.variantId === "v1")!;
      const statB = stats.find(s => s.variantId === "v2")!;

      expect(statA.sampleSize).toBe(10);
      expect(statA.avgSatisfaction).toBeCloseTo(0.8);
      expect(statA.avgEfficiency).toBeCloseTo(0.7);
      expect(statA.avgCost).toBeCloseTo(0.3);

      expect(statB.avgSatisfaction).toBeCloseTo(0.5);
      expect(statB.avgEfficiency).toBeCloseTo(0.6);
      expect(statB.avgCost).toBeCloseTo(0.4);
    });

    it("returns empty stats for nonexistent experiment", () => {
      const stats = framework.getVariantStats("exp_nonexistent");
      expect(stats).toHaveLength(0);
    });
  });

  describe("checkWinner", () => {
    it("returns null if sample size below minimum", () => {
      const exp = framework.createExperiment({
        name: "Winner Test",
        skillName: "test",
        status: "draft",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "b" },
        ],
        trafficSplit: [50, 50],
        minSampleSize: 50,
        optimizeFor: "satisfaction",
      });

      framework.startExperiment(exp.id);

      // Only 5 results each — below minSampleSize of 50
      for (let i = 0; i < 5; i++) {
        framework.recordResult(exp.id, "v1", `s_${i}`, "satisfaction", 0.9);
        framework.recordResult(exp.id, "v2", `s_${i}`, "satisfaction", 0.3);
      }

      const winner = framework.checkWinner(exp.id);
      expect(winner).toBeNull();
    });

    it("declares winner when sample size met and confidence sufficient", () => {
      const exp = framework.createExperiment({
        name: "Winner Declared",
        skillName: "test",
        status: "draft",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "b" },
        ],
        trafficSplit: [50, 50],
        minSampleSize: 20,
        optimizeFor: "satisfaction",
      });

      framework.startExperiment(exp.id);

      // Record enough data for both variants
      for (let i = 0; i < 25; i++) {
        framework.recordResult(exp.id, "v1", `s_a_${i}`, "satisfaction", 0.9);
        framework.recordResult(exp.id, "v2", `s_b_${i}`, "satisfaction", 0.4);
      }

      const winner = framework.checkWinner(exp.id);
      expect(winner).not.toBeNull();
      expect(winner!.variantId).toBe("v1");
      expect(winner!.label).toBe("A");

      // Experiment should be marked completed
      const loaded = framework.getExperiment(exp.id);
      expect(loaded!.status).toBe("completed");
      expect(loaded!.winnerId).toBe("v1");
      expect(loaded!.endedAt).toBeGreaterThan(0);
    });

    it("optimizes for cost (lower is better)", () => {
      const exp = framework.createExperiment({
        name: "Cost Optimize",
        skillName: "test",
        status: "draft",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "b" },
        ],
        trafficSplit: [50, 50],
        minSampleSize: 20,
        optimizeFor: "cost",
      });

      framework.startExperiment(exp.id);

      for (let i = 0; i < 25; i++) {
        framework.recordResult(exp.id, "v1", `s_a_${i}`, "cost", 0.7);
        framework.recordResult(exp.id, "v2", `s_b_${i}`, "cost", 0.2);
      }

      const winner = framework.checkWinner(exp.id);
      expect(winner).not.toBeNull();
      expect(winner!.variantId).toBe("v2"); // Lower cost wins
    });
  });

  describe("listExperiments", () => {
    it("lists all experiments", () => {
      framework.createExperiment({
        name: "Exp 1",
        skillName: "test",
        status: "draft",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "b" },
        ],
        trafficSplit: [50, 50],
        minSampleSize: 10,
        optimizeFor: "satisfaction",
      });
      framework.createExperiment({
        name: "Exp 2",
        skillName: "test",
        status: "running",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "b" },
        ],
        trafficSplit: [70, 30],
        minSampleSize: 10,
        optimizeFor: "efficiency",
      });

      const all = framework.listExperiments();
      expect(all).toHaveLength(2);

      const drafts = framework.listExperiments("draft");
      expect(drafts).toHaveLength(1);
      expect(drafts[0]!.name).toBe("Exp 1");

      const running = framework.listExperiments("running");
      expect(running).toHaveLength(1);
      expect(running[0]!.name).toBe("Exp 2");
    });
  });

  describe("autoEvaluate", () => {
    it("assigns variant, records metrics, and checks winner", () => {
      const exp = framework.createExperiment({
        name: "Auto Eval",
        skillName: "test",
        status: "draft",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "b" },
        ],
        trafficSplit: [50, 50],
        minSampleSize: 5,
        optimizeFor: "satisfaction",
      });

      framework.startExperiment(exp.id);

      // Run auto evaluations
      for (let i = 0; i < 10; i++) {
        const variant = framework.autoEvaluate(exp.id, `session_${i}`, {
          satisfaction: i < 5 ? 0.9 : 0.4,
          efficiency: 0.7,
          cost: 0.3,
        });
        expect(variant).not.toBeNull();
        expect(["v1", "v2"]).toContain(variant!.id);
      }

      const stats = framework.getVariantStats(exp.id);
      expect(stats.length).toBeGreaterThan(0);
      // Total sample size across variants should be 10
      const totalSamples = stats.reduce((sum, s) => sum + s.sampleSize, 0);
      expect(totalSamples).toBe(10);
    });

    it("returns null for non-running experiment", () => {
      const exp = framework.createExperiment({
        name: "Not Running",
        skillName: "test",
        status: "draft",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "a" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "b" },
        ],
        trafficSplit: [50, 50],
        minSampleSize: 10,
        optimizeFor: "satisfaction",
      });

      const result = framework.autoEvaluate(exp.id, "session_1", {
        satisfaction: 0.8,
        efficiency: 0.7,
        cost: 0.3,
      });
      expect(result).toBeNull();
    });
  });

  describe("getExperiment", () => {
    it("returns null for nonexistent id", () => {
      const result = framework.getExperiment("exp_nonexistent");
      expect(result).toBeNull();
    });

    it("retrieves a created experiment with all fields", () => {
      const created = framework.createExperiment({
        name: "Retrieve Test",
        skillName: "greeting",
        status: "draft",
        variants: [
          { id: "v1", label: "A", skillVersion: "1.0", prompt: "Hello" },
          { id: "v2", label: "B", skillVersion: "2.0", prompt: "Hi" },
        ],
        trafficSplit: [60, 40],
        minSampleSize: 100,
        optimizeFor: "efficiency",
      });

      const loaded = framework.getExperiment(created.id);
      expect(loaded).not.toBeNull();
      expect(loaded!.id).toBe(created.id);
      expect(loaded!.name).toBe("Retrieve Test");
      expect(loaded!.skillName).toBe("greeting");
      expect(loaded!.variants).toHaveLength(2);
      expect(loaded!.trafficSplit).toEqual([60, 40]);
      expect(loaded!.minSampleSize).toBe(100);
      expect(loaded!.optimizeFor).toBe("efficiency");
    });
  });
});
