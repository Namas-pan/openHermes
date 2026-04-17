/** SkillLoader — 扫描目录，解析 skill.json，懒加载 prompt. */

import { readdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Skill, SkillManifest } from "./types.js";
import {
  describeSkillContribution,
  type ContributionRecord,
} from "../capabilities/contributions.js";
import { log } from "../utils/logger.js";

interface LoadedSkill {
  skill: Skill;
  dir: string;
}

export class SkillLoader {
  private skills: Map<string, LoadedSkill> = new Map();
  private rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = resolve(rootDir);
  }

  async load(): Promise<void> {
    let entries: string[];
    try {
      entries = await readdir(this.rootDir);
    } catch {
      // 目录不存在即视为无技能
      return;
    }

    for (const entry of entries) {
      const dir = join(this.rootDir, entry);
      try {
        const s = await stat(dir);
        if (!s.isDirectory()) continue;
        const skill = await this.loadOne(dir);
        if (skill) this.skills.set(skill.skill.manifest.name, skill);
      } catch (err) {
        log.warn(`skill load failed at ${dir}`, String(err));
      }
    }
  }

  private async loadOne(dir: string): Promise<LoadedSkill | null> {
    const manifestPath = join(dir, "skill.json");
    let raw: string;
    try {
      raw = await readFile(manifestPath, "utf8");
    } catch {
      return null;
    }
    const manifest = JSON.parse(raw) as SkillManifest;
    validateManifest(manifest);

    let systemPrompt = manifest.prompt ?? "";
    if (manifest.promptFile) {
      const p = join(dir, manifest.promptFile);
      systemPrompt = await readFile(p, "utf8");
    }

    return { skill: { manifest, systemPrompt }, dir };
  }

  get(name: string): Skill | undefined {
    return this.skills.get(name)?.skill;
  }

  list(): SkillManifest[] {
    return Array.from(this.skills.values()).map((s) => s.skill.manifest);
  }

  listContributions(): ContributionRecord[] {
    return Array.from(this.skills.values()).map((entry) =>
      describeSkillContribution({
        manifest: entry.skill.manifest,
        source: {
          rootDir: this.rootDir,
          dir: entry.dir,
          manifestFile: join(entry.dir, "skill.json"),
        },
      }),
    );
  }

  get size(): number {
    return this.skills.size;
  }
}

function validateManifest(m: SkillManifest): void {
  if (!m.name) throw new Error("skill manifest missing name");
  if (!m.version) throw new Error("skill manifest missing version");
  if (m.prompt && m.promptFile) {
    throw new Error(
      `skill "${m.name}": prompt 与 promptFile 互斥，请二选一`,
    );
  }
  if (!m.prompt && !m.promptFile) {
    throw new Error(
      `skill "${m.name}": 必须提供 prompt 或 promptFile 之一`,
    );
  }
}
