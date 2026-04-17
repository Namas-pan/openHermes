/** Find Chrome/Edge/Chromium executable on the system. */

import { existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

export interface BrowserExecutable {
  kind: "chrome" | "edge" | "chromium" | "custom";
  path: string;
}

const DEFAULT_CDP_PORT = 9222;

/**
 * Find a suitable Chromium-based browser on the system.
 * Priority: custom path > Chrome > Edge > Chromium
 */
export function findBrowser(customPath?: string): BrowserExecutable | null {
  // 1. User-specified path
  if (customPath && existsSync(customPath)) {
    return { kind: "custom", path: customPath };
  }

  // 2. Platform-specific search
  const platform = process.platform;

  if (platform === "win32") {
    return findWindows();
  }
  if (platform === "darwin") {
    return findMac();
  }
  return findLinux();
}

function findWindows(): BrowserExecutable | null {
  const localAppData = process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local");
  const programFiles = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const programFiles64 = process.env.ProgramFiles || "C:\\Program Files";

  const candidates: Array<{ kind: BrowserExecutable["kind"]; path: string }> = [
    // Chrome
    { kind: "chrome", path: join(localAppData, "Google", "Chrome", "Application", "chrome.exe") },
    { kind: "chrome", path: join(programFiles64, "Google", "Chrome", "Application", "chrome.exe") },
    { kind: "chrome", path: join(programFiles, "Google", "Chrome", "Application", "chrome.exe") },
    // Edge
    { kind: "edge", path: join(programFiles64, "Microsoft", "Edge", "Application", "msedge.exe") },
    { kind: "edge", path: join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe") },
    { kind: "edge", path: join(localAppData, "Microsoft", "Edge", "Application", "msedge.exe") },
    // Chromium
    { kind: "chromium", path: join(localAppData, "Chromium", "Application", "chrome.exe") },
  ];

  for (const c of candidates) {
    if (existsSync(c.path)) return c;
  }
  return null;
}

function findMac(): BrowserExecutable | null {
  const candidates: Array<{ kind: BrowserExecutable["kind"]; path: string }> = [
    { kind: "chrome", path: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" },
    { kind: "edge", path: "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" },
    { kind: "chromium", path: "/Applications/Chromium.app/Contents/MacOS/Chromium" },
  ];

  for (const c of candidates) {
    if (existsSync(c.path)) return c;
  }
  return null;
}

function findLinux(): BrowserExecutable | null {
  // 1. Try native Linux browsers
  const commands = [
    { kind: "chrome" as const, cmd: "google-chrome" },
    { kind: "chrome" as const, cmd: "google-chrome-stable" },
    { kind: "edge" as const, cmd: "microsoft-edge" },
    { kind: "edge" as const, cmd: "microsoft-edge-stable" },
    { kind: "chromium" as const, cmd: "chromium-browser" },
    { kind: "chromium" as const, cmd: "chromium" },
  ];

  for (const { kind, cmd } of commands) {
    try {
      const path = execSync(`which ${cmd} 2>/dev/null`, { encoding: "utf-8" }).trim();
      if (path && existsSync(path)) return { kind, path };
    } catch {
      // not found
    }
  }

  // 2. WSL: try Windows-side browsers via /mnt/c
  return findWslWindows();
}

/** Find Windows-side Chrome/Edge when running in WSL. */
function findWslWindows(): BrowserExecutable | null {
  // Detect WSL by checking for /mnt/c
  if (!existsSync("/mnt/c")) return null;

  const username = process.env.USER || process.env.LOGNAME || "";
  const localAppData = username
    ? `/mnt/c/Users/${username}/AppData/Local`
    : "";

  const candidates: Array<{ kind: BrowserExecutable["kind"]; path: string }> = [];

  // Chrome
  if (localAppData) {
    candidates.push({ kind: "chrome", path: `${localAppData}/Google/Chrome/Application/chrome.exe` });
  }
  candidates.push({ kind: "chrome", path: "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe" });
  candidates.push({ kind: "chrome", path: "/mnt/c/Program Files (x86)/Google/Chrome/Application/chrome.exe" });

  // Edge
  candidates.push({ kind: "edge", path: "/mnt/c/Program Files/Microsoft/Edge/Application/msedge.exe" });
  candidates.push({ kind: "edge", path: "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" });
  if (localAppData) {
    candidates.push({ kind: "edge", path: `${localAppData}/Microsoft/Edge/Application/msedge.exe` });
  }

  for (const c of candidates) {
    if (existsSync(c.path)) return c;
  }
  return null;
}

export { DEFAULT_CDP_PORT };
