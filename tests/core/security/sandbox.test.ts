import { describe, it, expect } from "vitest";
import { SandboxExecutor, DEFAULT_SANDBOX_CONFIG } from "../../../src/core/security/sandbox.js";

// Note: These tests run locally since Docker may not be available in CI
describe("SandboxExecutor", () => {
  it("has correct defaults", () => {
    const config = DEFAULT_SANDBOX_CONFIG;
    expect(config.enabled).toBe(false);
    expect(config.memoryMB).toBe(512);
    expect(config.timeoutMs).toBe(30000);
    expect(config.networkDisabled).toBe(true);
  });

  it("executes a command locally when sandbox is disabled", async () => {
    const executor = new SandboxExecutor({ enabled: false });
    const result = await executor.exec("echo hello");
    expect(result.stdout.trim()).toBe("hello");
    expect(result.exitCode).toBe(0);
    expect(result.timedOut).toBe(false);
  });

  it("captures stderr", async () => {
    const executor = new SandboxExecutor({ enabled: false });
    const result = await executor.exec("echo error >&2");
    expect(result.stderr.trim()).toBe("error");
  });

  it("captures non-zero exit code", async () => {
    const executor = new SandboxExecutor({ enabled: false });
    const result = await executor.exec("sh -c 'exit 42'");
    // On Windows/git-bash, exit code propagation may vary
    expect(result.exitCode).not.toBe(0);
  });

  it("detects timeout", async () => {
    const executor = new SandboxExecutor({ enabled: false, timeoutMs: 100 });
    const command = process.platform === "win32"
      ? "powershell -NoProfile -NonInteractive -Command \"Start-Sleep -Seconds 5\""
      : "sleep 5";
    const result = await executor.exec(command);
    expect(result.timedOut).toBe(true);
  });

  it("executeCode runs JavaScript commands", async () => {
    const executor = new SandboxExecutor({ enabled: false, timeoutMs: 5000 });
    const result = await executor.executeCode("console.log('hello from node')", "javascript");
    expect(result.stdout.trim()).toBe("hello from node");
  });

  it("executeCode runs shell commands", async () => {
    const executor = new SandboxExecutor({ enabled: false, timeoutMs: 5000 });
    const result = await executor.executeCode("echo shell works", "shell");
    expect(result.stdout.trim()).toBe("shell works");
  });
});
