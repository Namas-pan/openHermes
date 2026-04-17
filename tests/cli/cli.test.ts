import { describe, it, expect } from "vitest";
import { buildCLI } from "../../src/cli/index.js";

describe("CLI", () => {
  it("builds CLI without errors", () => {
    const program = buildCLI();
    expect(program.name()).toBe("openhermes");
  });

  it("has start command", () => {
    const program = buildCLI();
    const startCmd = program.commands.find((c) => c.name() === "start");
    expect(startCmd).toBeDefined();
  });

  it("has config command", () => {
    const program = buildCLI();
    const configCmd = program.commands.find((c) => c.name() === "config");
    expect(configCmd).toBeDefined();
  });

  it("has version command", () => {
    const program = buildCLI();
    const versionCmd = program.commands.find((c) => c.name() === "version");
    expect(versionCmd).toBeDefined();
  });

  it("start command has expected options", () => {
    const program = buildCLI();
    const startCmd = program.commands.find((c) => c.name() === "start")!;
    const optionNames = startCmd.options.map((o) => o.long);
    expect(optionNames).toContain("--port");
    expect(optionNames).toContain("--host");
    expect(optionNames).toContain("--config");
  });
});
