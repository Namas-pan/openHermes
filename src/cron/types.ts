/** Cron types — scheduled task definitions. */

export interface CronJob {
  /** Unique job ID */
  id: string;
  /** Human-readable name */
  name: string;
  /** Schedule expression: cron "M H DoM Mon DoW" or "every:N" (minutes) or "at:ISO" (one-shot) */
  schedule: string;
  /** Prompt to execute */
  prompt: string;
  /** Deliver result to this channel ID (optional) */
  channelId?: string;
  /** Deliver result to this chat ID (optional) */
  chatId?: string;
  /** Whether the job is active */
  enabled: boolean;
  /** Last execution timestamp */
  lastRunAt?: number;
  /** Next scheduled execution timestamp */
  nextRunAt?: number;
}

export interface CronConfig {
  jobs: CronJob[];
  /** Check interval in ms (default 60000 = 1 minute) */
  tickIntervalMs?: number;
}
