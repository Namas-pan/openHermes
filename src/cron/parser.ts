/** Simple cron expression parser.
 *
 * Supports three formats:
 *   1. Standard 5-field cron: "M H DoM Mon DoW" (e.g., "0 9 * * *" = daily at 9:00)
 *   2. Interval: "every:N" where N is minutes (e.g., "every:30" = every 30 min)
 *   3. One-shot: "at:ISO" where ISO is a datetime string (e.g., "at:2026-04-14T10:00:00")
 */

export interface ParsedSchedule {
  type: "cron" | "interval" | "oneshot";
  /** For cron: [minute, hour, dayOfMonth, month, dayOfWeek] */
  fields?: number[];
  /** For interval: minutes between runs */
  intervalMinutes?: number;
  /** For oneshot: target timestamp */
  targetTime?: number;
}

export function parseSchedule(expr: string): ParsedSchedule {
  const trimmed = expr.trim();

  // "every:N" format
  if (trimmed.startsWith("every:")) {
    const minutes = parseInt(trimmed.slice(6), 10);
    if (isNaN(minutes) || minutes <= 0) {
      throw new Error(`Invalid interval: ${expr}`);
    }
    return { type: "interval", intervalMinutes: minutes };
  }

  // "at:ISO" format
  if (trimmed.startsWith("at:")) {
    const iso = trimmed.slice(3);
    const target = new Date(iso).getTime();
    if (isNaN(target)) {
      throw new Error(`Invalid datetime: ${expr}`);
    }
    return { type: "oneshot", targetTime: target };
  }

  // Standard 5-field cron
  const fields = trimmed.split(/\s+/);
  if (fields.length !== 5) {
    throw new Error(`Invalid cron expression (expected 5 fields): ${expr}`);
  }

  const parsed = fields.map((f, i) => parseField(f, i));
  return { type: "cron", fields: parsed };
}

/** Check if a schedule should fire at the given time. */
export function shouldFire(schedule: ParsedSchedule, now: Date): boolean {
  if (schedule.type === "interval") {
    // Fire at the top of the interval boundary
    const minutes = now.getHours() * 60 + now.getMinutes();
    return minutes % (schedule.intervalMinutes ?? 1) === 0 && now.getSeconds() < 60;
  }

  if (schedule.type === "oneshot") {
    const nowMs = now.getTime();
    const target = schedule.targetTime ?? 0;
    // Fire within a 1-minute window
    return nowMs >= target && nowMs < target + 60_000;
  }

  if (schedule.type === "cron" && schedule.fields) {
    const [min, hour, dom, month, dow] = schedule.fields;
    return (
      fieldMatches(min, now.getMinutes()) &&
      fieldMatches(hour, now.getHours()) &&
      fieldMatches(dom, now.getDate()) &&
      fieldMatches(month, now.getMonth() + 1) &&
      fieldMatches(dow, now.getDay())
    );
  }

  return false;
}

/** Parse a single cron field. Returns -1 for wildcard (*). */
function parseField(field: string, _index: number): number {
  if (field === "*") return -1;
  const val = parseInt(field, 10);
  if (isNaN(val)) {
    throw new Error(`Invalid cron field: ${field}`);
  }
  return val;
}

/** Check if a parsed field value matches the actual value. -1 means wildcard. */
function fieldMatches(parsed: number, actual: number): boolean {
  return parsed === -1 || parsed === actual;
}
