/** Sub-agent orchestrator — manages child agent spawning and lifecycle.
 *
 * Creates child AgentEngines with restricted toolsets,
 * runs them in the same process, and collects results.
 */

import { AgentEngine, type AgentConfig } from "./engine.js";
import { ToolRegistry } from "./tool-registry.js";
import { ScopedToolRegistry } from "./scoped-registry.js";
import {
  SubagentRegistry,
  DEFAULT_SUBAGENT_CONFIG,
  type SubagentRun,
  type SubagentConfig,
} from "./subagent-registry.js";
import type { ModelAdapter, ChatMessage } from "./adapters/base.js";

export interface OrchestratorDeps {
  adapter: ModelAdapter;
  parentToolRegistry: ToolRegistry;
  agentConfig: Partial<AgentConfig>;
  registry?: SubagentRegistry;
  subagentConfig?: Partial<SubagentConfig>;
}

export class SubagentOrchestrator {
  private adapter: ModelAdapter;
  private parentToolRegistry: ToolRegistry;
  private agentConfig: Partial<AgentConfig>;
  private registry: SubagentRegistry;
  private subagentConfig: SubagentConfig;

  constructor(deps: OrchestratorDeps) {
    this.adapter = deps.adapter;
    this.parentToolRegistry = deps.parentToolRegistry;
    this.agentConfig = deps.agentConfig;
    this.registry = deps.registry ?? new SubagentRegistry(deps.subagentConfig);
    this.subagentConfig = { ...DEFAULT_SUBAGENT_CONFIG, ...deps.subagentConfig };
  }

  /** Get the sub-agent registry. */
  getRegistry(): SubagentRegistry {
    return this.registry;
  }

  /** Spawn a child agent to execute a task.
   *
   * @param parentContextId - Identifier for the parent's context (for tracking)
   * @param depth - Current nesting depth (1 = direct child)
   * @param task - Task description for the child
   * @param options - Optional overrides
   * @returns The sub-agent run (with result if sync)
   */
  async spawn(
    parentContextId: string,
    depth: number,
    task: string,
    options?: {
      model?: string;
      mode?: "sync" | "async";
      history?: ChatMessage[];
      timeoutMs?: number;
    },
  ): Promise<SubagentRun> {
    const { mode = "sync" } = options ?? {};

    // Check limits
    const check = this.registry.canSpawn(parentContextId, depth);
    if (!check.allowed) {
      throw new Error(check.reason ?? "Cannot spawn sub-agent");
    }

    // Register the run
    const run = this.registry.register(parentContextId, depth, task);

    // Build child tool registry (exclude dangerous tools)
    const childRegistry = this.buildChildToolRegistry();

    // Build child agent config
    const childConfig: Partial<AgentConfig> = {
      ...this.agentConfig,
      model: options?.model ?? this.agentConfig.model,
      maxTurns: Math.min(
        this.subagentConfig.maxIterations,
        this.agentConfig.maxTurns ?? DEFAULT_SUBAGENT_CONFIG.maxIterations,
      ),
      systemPrompt: this.agentConfig.systemPrompt,
    };

    // Create child engine
    const childEngine = new AgentEngine(
      this.adapter,
      childRegistry,
      childConfig,
    );

    // Execute with timeout
    const timeoutMs = options?.timeoutMs ?? this.subagentConfig.timeoutMs;

    if (mode === "async") {
      // Fire and forget — run in background
      this.executeAsync(run, childEngine, task, options?.history ?? [], timeoutMs);
      return run;
    }

    // Sync mode — wait for completion
    return this.executeSync(run, childEngine, task, options?.history ?? [], timeoutMs);
  }

  private async executeSync(
    run: SubagentRun,
    engine: AgentEngine,
    task: string,
    history: ChatMessage[],
    timeoutMs: number,
  ): Promise<SubagentRun> {
    const timeoutPromise = new Promise<void>((_, reject) => {
      setTimeout(() => reject(new Error("timeout")), timeoutMs);
    });

    try {
      const result = await Promise.race([
        engine.run(task, history),
        timeoutPromise.then(() => { throw new Error("timeout"); }),
      ]);

      this.registry.complete(run.id, result.content, result.usage);
      run.model = result.content;
    } catch (err) {
      if ((err as Error).message === "timeout") {
        this.registry.timeout(run.id);
      } else {
        this.registry.fail(run.id, (err as Error).message);
      }
    }

    return this.registry.get(run.id) ?? run;
  }

  private executeAsync(
    run: SubagentRun,
    engine: AgentEngine,
    task: string,
    history: ChatMessage[],
    timeoutMs: number,
  ): void {
    const timeoutPromise = new Promise<void>((_, reject) => {
      setTimeout(() => reject(new Error("timeout")), timeoutMs);
    });

    Promise.race([
      engine.run(task, history),
      timeoutPromise.then(() => { throw new Error("timeout"); }),
    ]).then((result) => {
      this.registry.complete(run.id, result.content, result.usage);
    }).catch((err) => {
      if ((err as Error).message === "timeout") {
        this.registry.timeout(run.id);
      } else {
        this.registry.fail(run.id, (err as Error).message);
      }
    });
  }

  /** Build a child tool registry with excluded tools filtered out. */
  private buildChildToolRegistry(): ToolRegistry {
    if (!this.subagentConfig.inheritTools) {
      return new ToolRegistry();
    }

    const parentNames = this.parentToolRegistry.listNames();
    const allowed = parentNames.filter(
      (name) => !this.subagentConfig.excludeTools.includes(name),
    );
    return new ScopedToolRegistry(this.parentToolRegistry, allowed);
  }
}
