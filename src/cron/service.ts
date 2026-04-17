/** Cron service — scheduled task execution.
 *
 * Checks for due jobs every tick, runs them through an AgentEngine,
 * and optionally delivers results to a channel.
 */

import type { CronJob, CronConfig } from "./types.js";
import { parseSchedule, shouldFire } from "./parser.js";
import type { ChannelRegistry } from "../channels/registry.js";
import type { AgentEngine } from "../agent/engine.js";

export class CronService {
  private jobs: Map<string, CronJob> = new Map();
  private agentFactory: ((model?: string) => AgentEngine) | null = null;
  private channelRegistry: ChannelRegistry | null = null;
  private tickInterval: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private lastTickMinute = -1;

  constructor(config?: CronConfig) {
    this.tickInterval = config?.tickIntervalMs ?? 60_000;
    if (config?.jobs) {
      for (const job of config.jobs) {
        this.jobs.set(job.id, job);
      }
    }
  }

  /** Set the agent factory for creating engines. */
  setAgentFactory(factory: (model?: string) => AgentEngine): void {
    this.agentFactory = factory;
  }

  /** Set the channel registry for delivering results. */
  setChannelRegistry(registry: ChannelRegistry): void {
    this.channelRegistry = registry;
  }

  /** Start the cron scheduler. */
  start(): void {
    if (this.running) return;
    this.running = true;
    console.log(`[cron] Started with ${this.jobs.size} job(s)`);

    this.timer = setInterval(() => {
      this.tick().catch((err) => {
        console.error(`[cron] Tick error: ${err}`);
      });
    }, this.tickInterval);
  }

  /** Stop the scheduler. */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    console.log("[cron] Stopped");
  }

  /** Add a job. */
  addJob(job: CronJob): void {
    this.jobs.set(job.id, job);
  }

  /** Remove a job. */
  removeJob(id: string): boolean {
    return this.jobs.delete(id);
  }

  /** Get all jobs. */
  getJobs(): CronJob[] {
    return Array.from(this.jobs.values());
  }

  /** Execute one tick: check all jobs and run due ones. */
  private async tick(): Promise<void> {
    const now = new Date();
    const currentMinute = now.getHours() * 60 + now.getMinutes();

    // Prevent firing twice in the same minute
    if (currentMinute === this.lastTickMinute) return;
    this.lastTickMinute = currentMinute;

    for (const [id, job] of this.jobs) {
      if (!job.enabled) continue;

      try {
        const schedule = parseSchedule(job.schedule);
        if (shouldFire(schedule, now)) {
          await this.executeJob(job);
        }
      } catch (err) {
        console.error(`[cron] Error checking job ${id}: ${(err as Error).message}`);
      }
    }
  }

  /** Execute a single cron job. */
  private async executeJob(job: CronJob): Promise<void> {
    console.log(`[cron] Executing job: ${job.name} (${job.id})`);

    if (!this.agentFactory) {
      console.warn(`[cron] No agent factory, skipping job ${job.id}`);
      return;
    }

    const agent = this.agentFactory();

    try {
      const result = await agent.run(job.prompt);

      // Update last run time
      const updated = this.jobs.get(job.id);
      if (updated) {
        updated.lastRunAt = Date.now();
      }

      // Deliver to channel if configured
      if (job.channelId && job.chatId && this.channelRegistry && result.content) {
        const sent = await this.channelRegistry.sendToChannel(
          job.channelId,
          job.chatId,
          result.content,
        );
        if (!sent) {
          console.warn(`[cron] Failed to deliver to ${job.channelId}/${job.chatId}`);
        }
      }

      console.log(`[cron] Job ${job.id} completed: ${result.content?.slice(0, 100)}`);
    } catch (err) {
      console.error(`[cron] Job ${job.id} failed: ${(err as Error).message}`);
    }
  }
}
