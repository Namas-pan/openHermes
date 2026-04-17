/** Sub-agent registry — tracks running and completed child agents.
 *
 * In-memory tracking of sub-agent runs with optional result storage.
 */

export interface SubagentRun {
  /** Unique run ID */
  id: string;
  /** Parent agent context ID */
  parentContextId: string;
  /** Current depth (1 = direct child, 2 = grandchild) */
  depth: number;
  /** Run status */
  status: "running" | "completed" | "failed" | "timeout";
  /** Task description */
  task: string;
  /** Result text (set on completion) */
  result?: string;
  /** Error message (set on failure) */
  error?: string;
  /** Model used */
  model?: string;
  /** Token usage */
  usage?: {
    inputTokens: number;
    outputTokens: number;
  };
  /** Timestamp when run started */
  startedAt: number;
  /** Timestamp when run completed */
  completedAt?: number;
}

export interface SubagentConfig {
  /** Max nesting depth (default 2) */
  maxDepth: number;
  /** Max concurrent children per parent (default 5) */
  maxConcurrency: number;
  /** Timeout per child in ms (default 60000) */
  timeoutMs: number;
  /** Max iterations per child (default 20) */
  maxIterations: number;
  /** Whether children inherit parent tools (default true) */
  inheritTools: boolean;
  /** Tool names excluded from child toolset */
  excludeTools: string[];
}

export const DEFAULT_SUBAGENT_CONFIG: SubagentConfig = {
  maxDepth: 2,
  maxConcurrency: 5,
  timeoutMs: 60_000,
  maxIterations: 20,
  inheritTools: true,
  excludeTools: ["spawn", "subagent_list", "subagent_kill"],
};

export class SubagentRegistry {
  private runs: Map<string, SubagentRun> = new Map();
  private config: SubagentConfig;

  constructor(config?: Partial<SubagentConfig>) {
    this.config = { ...DEFAULT_SUBAGENT_CONFIG, ...config };
  }

  /** Register a new sub-agent run. Returns the run ID. */
  register(parentContextId: string, depth: number, task: string): SubagentRun {
    const id = `sa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const run: SubagentRun = {
      id,
      parentContextId,
      depth,
      status: "running",
      task,
      startedAt: Date.now(),
    };
    this.runs.set(id, run);
    return run;
  }

  /** Mark a run as completed with result. */
  complete(id: string, result: string, usage?: { inputTokens: number; outputTokens: number }): void {
    const run = this.runs.get(id);
    if (!run) return;
    run.status = "completed";
    run.result = result;
    run.usage = usage;
    run.completedAt = Date.now();
  }

  /** Mark a run as failed with error. */
  fail(id: string, error: string): void {
    const run = this.runs.get(id);
    if (!run) return;
    run.status = "failed";
    run.error = error;
    run.completedAt = Date.now();
  }

  /** Mark a run as timed out. */
  timeout(id: string): void {
    const run = this.runs.get(id);
    if (!run) return;
    run.status = "timeout";
    run.error = "Timed out";
    run.completedAt = Date.now();
  }

  /** Get a specific run by ID. */
  get(id: string): SubagentRun | undefined {
    return this.runs.get(id);
  }

  /** Get all runs for a parent context. */
  getByParent(parentContextId: string): SubagentRun[] {
    return Array.from(this.runs.values())
      .filter((r) => r.parentContextId === parentContextId);
  }

  /** Get running children for a parent. */
  getRunning(parentContextId: string): SubagentRun[] {
    return this.getByParent(parentContextId)
      .filter((r) => r.status === "running");
  }

  /** Check if a parent can spawn more children. */
  canSpawn(parentContextId: string, depth: number): { allowed: boolean; reason?: string } {
    if (depth > this.config.maxDepth) {
      return { allowed: false, reason: `Max depth ${this.config.maxDepth} exceeded` };
    }
    const running = this.getRunning(parentContextId);
    if (running.length >= this.config.maxConcurrency) {
      return { allowed: false, reason: `Max concurrency ${this.config.maxConcurrency} reached` };
    }
    return { allowed: true };
  }

  /** Get the config. */
  getConfig(): SubagentConfig {
    return { ...this.config };
  }

  /** Remove completed/failed runs older than a threshold (ms). */
  cleanup(maxAgeMs: number = 300_000): number {
    const now = Date.now();
    let removed = 0;
    for (const [id, run] of this.runs) {
      if (run.status !== "running" && run.completedAt && now - run.completedAt > maxAgeMs) {
        this.runs.delete(id);
        removed++;
      }
    }
    return removed;
  }

  /** Remove a specific run. */
  remove(id: string): boolean {
    return this.runs.delete(id);
  }

  /** Total count of tracked runs. */
  get size(): number {
    return this.runs.size;
  }
}
