/** Structured logger — minimal, no external dependencies. */

type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

let currentLevel: LogLevel =
  (process.env.LOG_LEVEL as LogLevel) || "info";

export function setLogLevel(level: LogLevel): void {
  currentLevel = level;
}

function shouldLog(level: LogLevel): boolean {
  return LEVEL_PRIORITY[level] >= LEVEL_PRIORITY[currentLevel];
}

function formatMessage(level: LogLevel, msg: string, data?: unknown): string {
  const ts = new Date().toISOString();
  const prefix = `${ts} ${level.toUpperCase().padEnd(5)}`;
  if (data !== undefined) {
    return `${prefix} [openhermes] ${msg} ${JSON.stringify(data)}`;
  }
  return `${prefix} [openhermes] ${msg}`;
}

export const log = {
  debug: (msg: string, data?: unknown) => {
    if (shouldLog("debug")) console.debug(formatMessage("debug", msg, data));
  },
  info: (msg: string, data?: unknown) => {
    if (shouldLog("info")) console.info(formatMessage("info", msg, data));
  },
  warn: (msg: string, data?: unknown) => {
    if (shouldLog("warn")) console.warn(formatMessage("warn", msg, data));
  },
  error: (msg: string, data?: unknown) => {
    if (shouldLog("error")) console.error(formatMessage("error", msg, data));
  },
};
