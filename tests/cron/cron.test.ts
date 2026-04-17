import { describe, it, expect } from "vitest";
import { parseSchedule, shouldFire } from "../../src/cron/parser.js";

// ── Cron parser tests ──

describe("parseSchedule", () => {
  it("parses standard 5-field cron", () => {
    const result = parseSchedule("0 9 * * *");
    expect(result.type).toBe("cron");
    expect(result.fields).toEqual([0, 9, -1, -1, -1]);
  });

  it("parses specific date cron", () => {
    const result = parseSchedule("30 14 1 1 *");
    expect(result.type).toBe("cron");
    expect(result.fields).toEqual([30, 14, 1, 1, -1]);
  });

  it("parses every:N interval", () => {
    const result = parseSchedule("every:30");
    expect(result.type).toBe("interval");
    expect(result.intervalMinutes).toBe(30);
  });

  it("parses at:ISO one-shot", () => {
    const result = parseSchedule("at:2026-04-14T10:00:00");
    expect(result.type).toBe("oneshot");
    expect(result.targetTime).toBe(new Date("2026-04-14T10:00:00").getTime());
  });

  it("rejects invalid cron fields", () => {
    expect(() => parseSchedule("0 9 * *")).toThrow("expected 5 fields");
  });

  it("rejects invalid interval", () => {
    expect(() => parseSchedule("every:abc")).toThrow("Invalid interval");
  });

  it("rejects zero interval", () => {
    expect(() => parseSchedule("every:0")).toThrow("Invalid interval");
  });

  it("rejects invalid datetime", () => {
    expect(() => parseSchedule("at:not-a-date")).toThrow("Invalid datetime");
  });
});

describe("shouldFire", () => {
  it("fires for matching cron expression", () => {
    const schedule = parseSchedule("30 14 * * *");
    const date = new Date("2026-04-14T14:30:00");
    expect(shouldFire(schedule, date)).toBe(true);
  });

  it("does not fire for non-matching time", () => {
    const schedule = parseSchedule("0 9 * * *");
    const date = new Date("2026-04-14T14:30:00");
    expect(shouldFire(schedule, date)).toBe(false);
  });

  it("fires for wildcard fields", () => {
    const schedule = parseSchedule("* * * * *");
    const date = new Date("2026-04-14T14:30:45");
    expect(shouldFire(schedule, date)).toBe(true);
  });

  it("interval fires at correct boundaries", () => {
    const schedule = parseSchedule("every:60");
    // At minute 0 (hour boundary)
    expect(shouldFire(schedule, new Date("2026-04-14T10:00:00"))).toBe(true);
    // At minute 30
    expect(shouldFire(schedule, new Date("2026-04-14T10:30:00"))).toBe(false);
  });

  it("interval every:15 fires at 0, 15, 30, 45", () => {
    const schedule = parseSchedule("every:15");
    expect(shouldFire(schedule, new Date("2026-04-14T10:00:00"))).toBe(true);
    expect(shouldFire(schedule, new Date("2026-04-14T10:15:00"))).toBe(true);
    expect(shouldFire(schedule, new Date("2026-04-14T10:30:00"))).toBe(true);
    expect(shouldFire(schedule, new Date("2026-04-14T10:45:00"))).toBe(true);
    expect(shouldFire(schedule, new Date("2026-04-14T10:10:00"))).toBe(false);
  });

  it("oneshot fires within 1-minute window", () => {
    const target = new Date("2026-04-14T10:00:00").getTime();
    const schedule = { type: "oneshot" as const, targetTime: target };

    expect(shouldFire(schedule, new Date("2026-04-14T10:00:00"))).toBe(true);
    expect(shouldFire(schedule, new Date("2026-04-14T10:00:30"))).toBe(true);
    expect(shouldFire(schedule, new Date("2026-04-14T10:01:00"))).toBe(false);
    expect(shouldFire(schedule, new Date("2026-04-14T09:59:59"))).toBe(false);
  });
});
