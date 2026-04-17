/** Tool common utilities — result constructors and helpers. Modeled after OpenClaw. */

export function textResult(text: string): string {
  return text;
}

export function jsonResult(data: unknown): string {
  return JSON.stringify(data);
}

export function failedTextResult(message: string): string {
  return JSON.stringify({ error: message });
}

/** Truncate string to maxLen with ellipsis indicator. */
export function truncate(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen) + `\n... [truncated, ${str.length} total chars]`;
}

/** Read a string parameter from args, with validation. */
export function readStringParam(
  args: Record<string, unknown>,
  name: string,
  required = true,
): string | undefined {
  const val = args[name];
  if (val == null || val === "") {
    if (required) throw new Error(`Missing required parameter: ${name}`);
    return undefined;
  }
  return String(val);
}

/** Read a number parameter from args. */
export function readNumberParam(
  args: Record<string, unknown>,
  name: string,
  defaultValue?: number,
): number | undefined {
  const val = args[name];
  if (val == null) return defaultValue;
  const n = Number(val);
  if (Number.isNaN(n)) throw new Error(`Invalid number for parameter: ${name}`);
  return n;
}

/** Validate that a resolved file path is within allowed roots.
 *  Prevents path traversal attacks (e.g. ../../etc/passwd).
 *  Returns null if valid, or an error message string if not.
 */
export function validateFilePath(resolved: string): string | null {
  const workspaceRoots = [
    process.cwd(),
    // Allow temp directories
    ...(() => {
      const tmp = process.env.TMP ?? process.env.TEMP ?? "/tmp";
      return [tmp];
    })(),
  ];

  // Deny patterns: sensitive system paths
  const denyPatterns = [
    /\/etc\//i,
    /\/proc\//i,
    /\/sys\//i,
    /[\\/]node_modules[\\/]/,
    /\.ssh[\\/]/i,
    /\.env$/i,
    /\.git[\\/]/i,
  ];

  for (const pat of denyPatterns) {
    if (pat.test(resolved)) {
      return `Access denied: path '${resolved}' matches denied pattern`;
    }
  }

  // Check if path is under an allowed root
  const normalized = resolved.replace(/\\/g, "/").toLowerCase();
  const isAllowed = workspaceRoots.some(root => {
    const normRoot = root.replace(/\\/g, "/").toLowerCase();
    return normalized.startsWith(normRoot);
  });

  if (!isAllowed) {
    return `Access denied: path '${resolved}' is outside allowed workspace roots`;
  }

  return null;
}
