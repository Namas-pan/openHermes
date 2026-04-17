/** cron tool — manage scheduled jobs. */

import type { ToolHandler } from "../tool-registry.js";
import type { CronService } from "../../cron/service.js";
import type { CronJob } from "../../cron/types.js";
import { readStringParam } from "./common.js";

type CronGetter = () => CronService | null;

export function createCronTool(getCron: CronGetter): ToolHandler {
  return {
    definition: {
      name: "cron",
      description:
        "管理定时任务。支持查看、添加、删除定时任务。" +
        "调度格式：标准 cron 表达式 \"M H DoM Mon DoW\"、\"every:N\"（每 N 分钟）、\"at:ISO\"（一次性）。" +
        "每个任务包含一个 prompt，到时间后会由 AI 执行该 prompt。",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["list", "add", "remove", "toggle"],
            description: "操作类型：list=列出所有任务，add=添加任务，remove=删除任务，toggle=启用/禁用",
          },
          job: {
            type: "object",
            description: "任务定义（add 操作需要）",
            properties: {
              id: { type: "string", description: "任务唯一 ID" },
              name: { type: "string", description: "任务名称" },
              schedule: { type: "string", description: "调度表达式" },
              prompt: { type: "string", description: "要执行的 prompt" },
              channelId: { type: "string", description: "结果投递渠道 ID（可选）" },
              chatId: { type: "string", description: "结果投递聊天 ID（可选）" },
              enabled: { type: "boolean", description: "是否启用（默认 true）" },
            },
          },
          job_id: {
            type: "string",
            description: "任务 ID（remove/toggle 操作需要）",
          },
        },
        required: ["action"],
      },
    },

    async execute(args: Record<string, unknown>): Promise<string> {
      const service = getCron();
      if (!service) return JSON.stringify({ error: "Cron service not available" });

      const action = readStringParam(args, "action");

      try {
        switch (action) {
          case "list": {
            const jobs = service.getJobs();
            return JSON.stringify({ count: jobs.length, jobs });
          }

          case "add": {
            const jobDef = args.job as Partial<CronJob> | undefined;
            if (!jobDef) return JSON.stringify({ error: "Missing 'job' object for add action" });
            if (!jobDef.id) return JSON.stringify({ error: "Missing job.id" });
            if (!jobDef.schedule) return JSON.stringify({ error: "Missing job.schedule" });
            if (!jobDef.prompt) return JSON.stringify({ error: "Missing job.prompt" });

            const job: CronJob = {
              id: jobDef.id,
              name: jobDef.name || jobDef.id,
              schedule: jobDef.schedule,
              prompt: jobDef.prompt,
              channelId: jobDef.channelId,
              chatId: jobDef.chatId,
              enabled: jobDef.enabled !== false,
            };

            service.addJob(job);
            return JSON.stringify({ status: "added", job });
          }

          case "remove": {
            const jobId = readStringParam(args, "job_id");
            if (!jobId) return JSON.stringify({ error: "Missing 'job_id' for remove action" });

            const removed = service.removeJob(jobId);
            return JSON.stringify({ status: removed ? "removed" : "not_found", jobId });
          }

          case "toggle": {
            const jobId = readStringParam(args, "job_id");
            if (!jobId) return JSON.stringify({ error: "Missing 'job_id' for toggle action" });

            const jobs = service.getJobs();
            const existing = jobs.find((j) => j.id === jobId);
            if (!existing) return JSON.stringify({ error: "Job not found", jobId });

            existing.enabled = !existing.enabled;
            service.removeJob(jobId);
            service.addJob(existing);
            return JSON.stringify({ status: "toggled", jobId, enabled: existing.enabled });
          }

          default:
            return JSON.stringify({ error: `Unknown action: ${action}` });
        }
      } catch (err) {
        return JSON.stringify({ error: (err as Error).message });
      }
    },
  };
}
