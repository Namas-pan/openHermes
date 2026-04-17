/** Skill types — prompt + tool whitelist + 模型参数的业务技能包. */

export interface SkillManifest {
  name: string;
  version: string;
  description?: string;
  /** Declared capability hints for unified contribution listing. */
  provides?: string[];
  /** 直接内联的 system prompt. 与 promptFile 互斥. */
  prompt?: string;
  /** 相对 manifest 所在目录的 prompt 文件路径. */
  promptFile?: string;
  /** 工具名白名单. 为空则表示不限制. */
  tools?: string[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface Skill {
  readonly manifest: SkillManifest;
  readonly systemPrompt: string;
}
