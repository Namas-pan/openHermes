import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SkillLoader } from "../../src/skills/loader.js";

function makeSkill(
  root: string,
  name: string,
  manifest: Record<string, unknown>,
  promptFileContent?: string,
): void {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "skill.json"), JSON.stringify(manifest));
  if (promptFileContent !== undefined && typeof manifest.promptFile === "string") {
    writeFileSync(join(dir, manifest.promptFile), promptFileContent);
  }
}

describe("SkillLoader", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "oh-sk-"));
  });

  it("missing directory no-ops", async () => {
    const l = new SkillLoader(join(root, "nope"));
    await l.load();
    expect(l.size).toBe(0);
  });

  it("loads inline prompt skill", async () => {
    makeSkill(root, "greet", {
      name: "greet",
      version: "0.1.0",
      prompt: "hello",
      tools: ["echo"],
    });
    const l = new SkillLoader(root);
    await l.load();
    expect(l.size).toBe(1);
    const s = l.get("greet")!;
    expect(s.systemPrompt).toBe("hello");
    expect(s.manifest.tools).toEqual(["echo"]);
    rmSync(root, { recursive: true, force: true });
  });

  it("resolves promptFile relative to skill dir", async () => {
    makeSkill(
      root,
      "reviewer",
      { name: "reviewer", version: "0.1.0", promptFile: "./prompt.md" },
      "long prompt content",
    );
    const l = new SkillLoader(root);
    await l.load();
    expect(l.get("reviewer")!.systemPrompt).toBe("long prompt content");
    rmSync(root, { recursive: true, force: true });
  });

  it("rejects prompt + promptFile both set", async () => {
    makeSkill(root, "bad", {
      name: "bad",
      version: "0.1.0",
      prompt: "x",
      promptFile: "./p.md",
    });
    const l = new SkillLoader(root);
    await l.load();
    expect(l.size).toBe(0);
    rmSync(root, { recursive: true, force: true });
  });

  it("rejects neither prompt nor promptFile", async () => {
    makeSkill(root, "bad", { name: "bad", version: "0.1.0" });
    const l = new SkillLoader(root);
    await l.load();
    expect(l.size).toBe(0);
    rmSync(root, { recursive: true, force: true });
  });

  it("list returns all manifests", async () => {
    makeSkill(root, "a", { name: "a", version: "0.1.0", prompt: "pa" });
    makeSkill(root, "b", { name: "b", version: "0.1.0", prompt: "pb" });
    const l = new SkillLoader(root);
    await l.load();
    expect(l.list().map((m) => m.name).sort()).toEqual(["a", "b"]);
    rmSync(root, { recursive: true, force: true });
  });

  it("exposes unified contribution records", async () => {
    makeSkill(root, "ops", {
      name: "ops",
      version: "0.1.0",
      prompt: "triage incidents",
      tools: ["sessions_list", "memory_search"],
      provides: ["workflow.ops"],
    });
    const l = new SkillLoader(root);
    await l.load();
    const contribution = l.listContributions()[0];
    expect(contribution?.manifest.kind).toBe("skill");
    expect(contribution?.capabilities.tools).toEqual(["memory_search", "sessions_list"]);
    expect(contribution?.migration.preferredPath).toBe("skill");
    rmSync(root, { recursive: true, force: true });
  });
});
