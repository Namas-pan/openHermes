/** Skill A/B testing framework — version management, traffic splitting, performance tracking.
 *
 * Enables running multiple versions of a skill concurrently, measuring their
 * performance, and automatically promoting the winner.
 */

import type { DatabaseApi } from "../persistence/database.js";

export interface Experiment {
  id: string;
  name: string;
  skillName: string;
  status: "draft" | "running" | "paused" | "completed";
  /** Variants being tested (at least 2 for A/B) */
  variants: ExperimentVariant[];
  /** Traffic split percentages — must sum to 100 */
  trafficSplit: number[];
  /** Start time */
  startedAt: number | null;
  endedAt: number | null;
  /** Minimum sample size before declaring a winner */
  minSampleSize: number;
  /** Metric to optimize: "satisfaction" | "efficiency" | "cost" */
  optimizeFor: "satisfaction" | "efficiency" | "cost";
  /** Winning variant ID (set when experiment completes) */
  winnerId: string | null;
  createdAt: number;
}

export interface ExperimentVariant {
  id: string;
  label: string; // e.g., "A" or "B"
  skillVersion: string;
  prompt: string;
  model?: string;
  temperature?: number;
}

export interface ExperimentResult {
  experimentId: string;
  variantId: string;
  sessionId: string;
  metric: string;
  value: number;
  createdAt: number;
}

export interface VariantStats {
  variantId: string;
  label: string;
  sampleSize: number;
  avgSatisfaction: number;
  avgEfficiency: number;
  avgCost: number;
  conversionRate: number;
  confidence: number;
}

export class ABTestFramework {
  private db: DatabaseApi;

  constructor(db: DatabaseApi) {
    this.db = db;
    this.ensureTables();
  }

  private ensureTables(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS ab_experiments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        skill_name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft',
        variants TEXT NOT NULL,
        traffic_split TEXT NOT NULL,
        started_at REAL,
        ended_at REAL,
        min_sample_size INTEGER DEFAULT 50,
        optimize_for TEXT DEFAULT 'satisfaction',
        winner_id TEXT,
        created_at REAL NOT NULL
      );
    `);
    this.db.run(`
      CREATE TABLE IF NOT EXISTS ab_results (
        id TEXT PRIMARY KEY,
        experiment_id TEXT NOT NULL,
        variant_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        metric TEXT NOT NULL,
        value REAL NOT NULL,
        created_at REAL NOT NULL
      );
    `);
    this.db.run("CREATE INDEX IF NOT EXISTS idx_ab_exp_status ON ab_experiments(status)");
    this.db.run("CREATE INDEX IF NOT EXISTS idx_ab_results_exp ON ab_results(experiment_id)");
    this.db.run("CREATE INDEX IF NOT EXISTS idx_ab_results_variant ON ab_results(variant_id)");
  }

  /** Create a new experiment. */
  createExperiment(experiment: Omit<Experiment, "id" | "createdAt" | "winnerId" | "startedAt" | "endedAt">): Experiment {
    const id = `exp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const now = Date.now();

    this.validateTrafficSplit(experiment.trafficSplit, experiment.variants.length);

    this.db.run(
      "INSERT INTO ab_experiments (id, name, skill_name, status, variants, traffic_split, started_at, ended_at, min_sample_size, optimize_for, winner_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [
        id, experiment.name, experiment.skillName, experiment.status,
        JSON.stringify(experiment.variants),
        JSON.stringify(experiment.trafficSplit),
        null, null,
        experiment.minSampleSize ?? 50,
        experiment.optimizeFor ?? "satisfaction",
        null, now,
      ],
    );

    return {
      id, ...experiment, startedAt: null, endedAt: null, winnerId: null, createdAt: now,
    };
  }

  /** Start an experiment (changes status to "running"). */
  startExperiment(experimentId: string): void {
    const now = Date.now();
    this.db.run(
      "UPDATE ab_experiments SET status = 'running', started_at = ? WHERE id = ?",
      [now, experimentId],
    );
  }

  /** Pause an experiment. */
  pauseExperiment(experimentId: string): void {
    this.db.run("UPDATE ab_experiments SET status = 'paused' WHERE id = ?", [experimentId]);
  }

  /** Assign a variant for a new request (traffic splitting). */
  assignVariant(experimentId: string): ExperimentVariant | null {
    const experiment = this.getExperiment(experimentId);
    if (!experiment || experiment.status !== "running") return null;

    // Deterministic random based on current time
    const roll = Math.random() * 100;
    let cumulative = 0;
    for (let i = 0; i < experiment.variants.length; i++) {
      cumulative += experiment.trafficSplit[i]!;
      if (roll < cumulative) {
        return experiment.variants[i]!;
      }
    }
    return experiment.variants[0]!;
  }

  /** Record a result for a variant. */
  recordResult(experimentId: string, variantId: string, sessionId: string, metric: string, value: number): void {
    const id = `res_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    this.db.run(
      "INSERT INTO ab_results (id, experiment_id, variant_id, session_id, metric, value, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [id, experimentId, variantId, sessionId, metric, value, Date.now()],
    );
  }

  /** Get aggregate stats per variant. */
  getVariantStats(experimentId: string): VariantStats[] {
    const experiment = this.getExperiment(experimentId);
    if (!experiment) return [];

    return experiment.variants.map((variant) => {
      const stats = this.computeVariantStats(experimentId, variant.id, variant.label);
      return stats;
    });
  }

  /** Check if an experiment has enough data to declare a winner. */
  checkWinner(experimentId: string): VariantStats | null {
    const experiment = this.getExperiment(experimentId);
    if (!experiment || experiment.status !== "running") return null;

    const allStats = this.getVariantStats(experimentId);
    if (allStats.length < 2) return null;

    // Check minimum sample size
    const allAboveMin = allStats.every(s => s.sampleSize >= experiment.minSampleSize);
    if (!allAboveMin) return null;

    // Find the best variant based on optimization metric
    const metricKey = experiment.optimizeFor === "satisfaction" ? "avgSatisfaction"
      : experiment.optimizeFor === "efficiency" ? "avgEfficiency"
      : "avgCost";

    // Sort by metric (for cost, lower is better; for others, higher is better)
    const sorted = [...allStats].sort((a, b) => {
      if (experiment.optimizeFor === "cost") return (a as any)[metricKey] - (b as any)[metricKey];
      return (b as any)[metricKey] - (a as any)[metricKey];
    });

    const winner = sorted[0]!;

    // Check statistical confidence (simplified: require >60% confidence)
    if (winner.confidence < 0.6) return null;

    // Record winner
    this.db.run(
      "UPDATE ab_experiments SET status = 'completed', winner_id = ?, ended_at = ? WHERE id = ?",
      [winner.variantId, Date.now(), experimentId],
    );

    return winner;
  }

  /** Get all experiments. */
  listExperiments(status?: Experiment["status"]): Experiment[] {
    const sql = status
      ? "SELECT * FROM ab_experiments WHERE status = ? ORDER BY created_at DESC"
      : "SELECT * FROM ab_experiments ORDER BY created_at DESC";

    const stmt = status ? this.db.prepare(sql) : this.db.prepare(sql);
    if (status) stmt.bind([status]);
    else stmt.bind([]);

    const results: Experiment[] = [];
    while (stmt.step()) {
      results.push(this.mapExperiment(stmt.getAsObject() as Record<string, unknown>));
    }
    stmt.free();
    return results;
  }

  /** Get a single experiment. */
  getExperiment(id: string): Experiment | null {
    const stmt = this.db.prepare("SELECT * FROM ab_experiments WHERE id = ?");
    stmt.bind([id]);

    if (!stmt.step()) {
      stmt.free();
      return null;
    }

    const row = stmt.getAsObject() as Record<string, unknown>;
    stmt.free();
    return this.mapExperiment(row);
  }

  /** Auto-run check: assign variant, record result after session. */
  autoEvaluate(experimentId: string, sessionId: string, metrics: {
    satisfaction: number; efficiency: number; cost: number;
  }): ExperimentVariant | null {
    const variant = this.assignVariant(experimentId);
    if (!variant) return null;

    // Record all metrics
    this.recordResult(experimentId, variant.id, sessionId, "satisfaction", metrics.satisfaction);
    this.recordResult(experimentId, variant.id, sessionId, "efficiency", metrics.efficiency);
    this.recordResult(experimentId, variant.id, sessionId, "cost", metrics.cost);

    // Check for winner after each evaluation
    this.checkWinner(experimentId);

    return variant;
  }

  private computeVariantStats(experimentId: string, variantId: string, label: string): VariantStats {
    // Count and average per metric
    const stmt = this.db.prepare(
      "SELECT metric, COUNT(*) as cnt, AVG(value) as avg_val FROM ab_results WHERE experiment_id = ? AND variant_id = ? GROUP BY metric",
    );
    stmt.bind([experimentId, variantId]);

    let sampleSize = 0;
    let avgSatisfaction = 0, avgEfficiency = 0, avgCost = 0;
    let satCount = 0, effCount = 0, costCount = 0;

    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      const metric = row.metric as string;
      const cnt = row.cnt as number;
      const avg = row.avg_val as number;
      sampleSize += cnt;

      if (metric === "satisfaction") { avgSatisfaction = avg; satCount = cnt; }
      else if (metric === "efficiency") { avgEfficiency = avg; effCount = cnt; }
      else if (metric === "cost") { avgCost = avg; costCount = cnt; }
    }
    stmt.free();

    // Simple confidence: based on sample size (simplified z-score approximation)
    const confidence = sampleSize >= 100 ? 0.95 : sampleSize >= 50 ? 0.8 : sampleSize >= 20 ? 0.6 : 0.3;

    return {
      variantId, label,
      sampleSize: Math.max(satCount, effCount, costCount),
      avgSatisfaction, avgEfficiency, avgCost,
      conversionRate: avgSatisfaction, // Use satisfaction as proxy
      confidence,
    };
  }

  private validateTrafficSplit(split: number[], variantCount: number): void {
    if (split.length !== variantCount) {
      throw new Error(`Traffic split has ${split.length} entries but ${variantCount} variants`);
    }
    const total = split.reduce((a, b) => a + b, 0);
    if (Math.abs(total - 100) > 1) {
      throw new Error(`Traffic split must sum to 100, got ${total}`);
    }
  }

  private mapExperiment(row: Record<string, unknown>): Experiment {
    return {
      id: row.id as string,
      name: row.name as string,
      skillName: row.skill_name as string,
      status: row.status as Experiment["status"],
      variants: JSON.parse(row.variants as string),
      trafficSplit: JSON.parse(row.traffic_split as string),
      startedAt: row.started_at as number | null,
      endedAt: row.ended_at as number | null,
      minSampleSize: row.min_sample_size as number,
      optimizeFor: row.optimize_for as Experiment["optimizeFor"],
      winnerId: row.winner_id as string | null,
      createdAt: row.created_at as number,
    };
  }
}
