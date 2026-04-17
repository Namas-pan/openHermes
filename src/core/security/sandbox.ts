/** Docker sandbox executor — isolate tool execution in containers.
 *
 * Inspired by OpenClaw's Docker sandbox mode.
 * Falls back to local execution if Docker is not available.
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface SandboxConfig {
  enabled: boolean;
  image: string;
  memoryMB: number;
  cpuQuota: number;
  timeoutMs: number;
  networkDisabled: boolean;
  readOnlyRoot: boolean;
  maxFileSize: number;
}

export const DEFAULT_SANDBOX_CONFIG: SandboxConfig = {
  enabled: false,
  image: "openhermes/sandbox:latest",
  memoryMB: 512,
  cpuQuota: 1.0,
  timeoutMs: 30000,
  networkDisabled: true,
  readOnlyRoot: true,
  maxFileSize: 10 * 1024 * 1024, // 10MB
};

export interface SandboxResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export class SandboxExecutor {
  private config: SandboxConfig;
  private dockerAvailable: boolean | null = null;
  private bashAvailable: boolean | null = null;

  constructor(config?: Partial<SandboxConfig>) {
    this.config = { ...DEFAULT_SANDBOX_CONFIG, ...config };
  }

  /** Check if Docker is available on this system. */
  async isDockerAvailable(): Promise<boolean> {
    if (this.dockerAvailable !== null) return this.dockerAvailable;

    try {
      const { stdout } = await execFileAsync("docker", ["--version"], { timeout: 5000 });
      this.dockerAvailable = stdout.includes("Docker");
    } catch {
      this.dockerAvailable = false;
    }
    return this.dockerAvailable;
  }

  /** Execute a command in a Docker container. */
  async exec(command: string, input?: string): Promise<SandboxResult> {
    if (!this.config.enabled) {
      // Sandbox disabled, execute locally
      return this.execLocal(command, input);
    }

    const dockerAvailable = await this.isDockerAvailable();
    if (!dockerAvailable) {
      return this.execLocal(command, input);
    }

    return this.execDocker(command, input);
  }

  /** Execute a script in a specific language inside the sandbox. */
  async executeCode(code: string, language: string): Promise<SandboxResult> {
    if (language === "python") {
      return this.execProgram(process.platform === "win32" ? "python" : "python3", ["-c", code]);
    }

    if (language === "bash" || language === "shell") {
      return this.exec(code);
    }

    return this.execProgram("node", ["-e", code]);
  }

  /** Pull the sandbox Docker image if not present. */
  async pullImage(): Promise<boolean> {
    try {
      await execFileAsync("docker", ["pull", this.config.image], { timeout: 120000 });
      return true;
    } catch {
      return false;
    }
  }

  /** Clean up any leftover sandbox containers. */
  async cleanup(): Promise<void> {
    try {
      await execFileAsync("docker", [
        "container", "prune", "--filter", "label=openhermes.sandbox=true", "-f",
      ], { timeout: 10000 });
    } catch {
      // Ignore cleanup errors
    }
  }

  private async execDocker(command: string, input?: string): Promise<SandboxResult> {
    const args = [
      "run", "--rm",
      "--label", "openhermes.sandbox=true",
      "--memory", `${this.config.memoryMB}m`,
      "--cpus", String(this.config.cpuQuota),
      ...(this.config.networkDisabled ? ["--network", "none"] : []),
      ...(this.config.readOnlyRoot ? ["--read-only"] : []),
      "--stop-timeout", String(Math.ceil(this.config.timeoutMs / 1000)),
      this.config.image,
      "sh", "-c", command,
    ];

    try {
      const options: Record<string, unknown> = {
        timeout: this.config.timeoutMs + 5000,
        maxBuffer: this.config.maxFileSize,
      };
      if (input) {
        options.input = Buffer.from(input);
      }
      const result = await execFileAsync("docker", args, options as import("node:child_process").ExecFileOptions);

      return { exitCode: 0, stdout: String(result.stdout), stderr: String(result.stderr), timedOut: false };
    } catch (err: unknown) {
      const error = err as { stdout?: string | Buffer; stderr?: string | Buffer; killed?: boolean; code?: string };
      return {
        exitCode: 1,
        stdout: String(error.stdout ?? ""),
        stderr: String(error.stderr ?? (err as Error).message),
        timedOut: error.killed === true || error.code === "ETIMEDOUT",
      };
    }
  }

  private async execLocal(command: string, input?: string): Promise<SandboxResult> {
    const { file, args } = await this.resolveLocalShell(command);
    return this.execProgram(file, args, input);
  }

  private async execProgram(file: string, args: string[], input?: string): Promise<SandboxResult> {
    try {
      const options: Record<string, unknown> = {
        timeout: this.config.timeoutMs,
        maxBuffer: this.config.maxFileSize,
      };
      if (input) {
        options.input = Buffer.from(input);
      }
      const result = await execFileAsync(file, args, options as import("node:child_process").ExecFileOptions);
      return { exitCode: 0, stdout: String(result.stdout), stderr: String(result.stderr), timedOut: false };
    } catch (err: unknown) {
      const error = err as {
        stdout?: string | Buffer;
        stderr?: string | Buffer;
        killed?: boolean;
        code?: string;
        status?: number;
        signal?: string;
      };
      return {
        exitCode: error.status ?? 1,
        stdout: String(error.stdout ?? ""),
        stderr: String(error.stderr ?? (err as Error).message),
        timedOut: error.killed === true || error.code === "ETIMEDOUT" || error.signal === "SIGTERM",
      };
    }
  }

  private async resolveLocalShell(command: string): Promise<{ file: string; args: string[] }> {
    if (process.platform === "win32" && await this.isBashAvailable()) {
      return { file: "bash", args: ["-lc", command] };
    }

    if (process.platform === "win32") {
      return { file: "cmd", args: ["/c", command] };
    }

    return { file: "sh", args: ["-c", command] };
  }

  private async isBashAvailable(): Promise<boolean> {
    if (this.bashAvailable !== null) return this.bashAvailable;

    try {
      await execFileAsync("bash", ["--version"], { timeout: 5000 });
      this.bashAvailable = true;
    } catch {
      this.bashAvailable = false;
    }

    return this.bashAvailable;
  }
}
