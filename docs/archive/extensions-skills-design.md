# Extensions & Skills 设计 RFC

> 对应 `extensions/` 与 `skills/` 目录（当前为空）。本文档给出装载机制、目录约定、接口、示例与测试点。**用户确认后再动代码**。

## 1. 概念与边界

| 概念 | 位置 | 职责 | 生命周期 |
|---|---|---|---|
| Plugin | 代码内 / 内置 | 系统级能力（新 channel / 新服务） | 进程启动 → stop |
| **Extension** | `extensions/*/` | 第三方扩展：注册 tools / adapters / channels / memory providers | 进程启动扫描 |
| **Skill** | `skills/*/` | 业务技能包（system prompt + tool 子集 + 参数） | Agent run 按需加载 |

**关键区别**：Extension 注入到全局注册表；Skill 只影响单次 Agent 运行的 prompt 与 tool 白名单。

## 2. 目录约定

```
extensions/
└── my-weather/
    ├── extension.json        # 清单文件
    └── index.ts              # 默认导出 Extension
skills/
└── code-reviewer/
    ├── skill.json            # 清单：name/description/prompt/tools
    └── prompt.md             # （可选）system prompt 外部化
```

## 3. 清单 Schema

### 3.1 `extension.json`

```json
{
  "name": "my-weather",
  "version": "0.1.0",
  "description": "天气查询工具",
  "entry": "./index.ts",
  "provides": ["tools"],
  "dependencies": []
}
```

### 3.2 `skill.json`

```json
{
  "name": "code-reviewer",
  "version": "0.1.0",
  "description": "代码审查技能",
  "prompt": "你是资深代码审查员...",
  "promptFile": "./prompt.md",
  "tools": ["read_file", "search_code"],
  "model": "claude-sonnet-4-6",
  "temperature": 0.2
}
```

`prompt` 与 `promptFile` 二选一；`tools` 是白名单（从 ToolRegistry 过滤）。

## 4. TS 接口

```ts
// src/extensions/types.ts
export interface ExtensionContext {
  registerTool(handler: ToolHandler): void;
  registerAdapter(adapter: ModelAdapter): void;
  registerChannel(channel: Channel): void;
  registerMemoryProvider(p: ExternalMemoryProvider): void;
  log: PluginContext["log"];
}

export interface Extension {
  readonly manifest: ExtensionManifest;
  activate(ctx: ExtensionContext): Promise<void>;
  deactivate?(): Promise<void>;
}

// src/skills/types.ts
export interface SkillManifest {
  name: string;
  version: string;
  description?: string;
  prompt?: string;
  promptFile?: string;
  tools?: string[];       // 工具白名单
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface Skill {
  readonly manifest: SkillManifest;
  readonly systemPrompt: string;     // 解析 prompt / promptFile 后的最终串
}
```

## 5. Loader 行为

### 5.1 ExtensionLoader（`src/extensions/loader.ts`）

1. 扫描 `extensions/*/extension.json`
2. 按 `dependencies` 拓扑排序
3. 动态 `import(entry)`，取 `default` 导出（必须是 Extension）
4. 逐个 `activate(ctx)`，异常隔离：单个失败不影响其他
5. 暴露 `listLoaded()`, `deactivateAll()`

### 5.2 SkillLoader（`src/skills/loader.ts`）

1. 启动时扫描 `skills/*/skill.json`，解析 manifest
2. 懒加载 `prompt` / `promptFile`
3. 暴露 `get(name): Skill | undefined`, `list(): SkillManifest[]`
4. Agent 调用：`agent.useSkill(name)` → 覆盖 systemPrompt / tool 白名单 / 模型参数（本 run 有效）

## 6. Agent 集成

`AgentEngine` 新增可选 `applySkill(skill: Skill)`：

```ts
agent.applySkill(skill);        // 覆盖 systemPrompt + 收窄 registry
await agent.run(userMsg);
```

收窄工具集通过在 registry 外包一层 `ScopedRegistry`（只暴露白名单工具），**不** 修改全局 registry。

## 7. 示例落地

本轮落地最小示例（用于测试，不是功能大爆炸）：

- `extensions/example-echo/` — 注册一个 `echo` 工具，用于验证 ExtensionLoader
- `skills/example-greeter/` — 最小 skill.json + 内嵌 prompt

## 8. 测试设计

```
tests/extensions/
├── loader.test.ts     # 扫描、拓扑、失败隔离、deactivate
└── fixtures/
    ├── ext-ok/
    └── ext-bad/       # 故意抛错的扩展
tests/skills/
├── loader.test.ts     # manifest 解析、prompt/promptFile 互斥、tool 白名单
└── scoped-registry.test.ts
```

用例要点：
- 扫描空目录不报错
- `promptFile` 路径为相对清单目录
- 白名单含未注册工具 → warn 但不崩溃
- 循环依赖检测

## 9. 安全考虑

- Extension 本质是动态 `import`，等同于执行任意代码。文档须注明：**只加载受信任来源**
- 未来可增加签名校验 / 沙箱（非本轮）

## 10. 对现有代码的影响

新增：
- `src/extensions/{types,loader,scoped-registry}.ts`
- `src/skills/{types,loader}.ts`
- `extensions/example-echo/`、`skills/example-greeter/`
- 对应测试

改动（小面积）：
- `src/agent/engine.ts`：新增 `applySkill()` 与 `useRegistry()` 能力；systemPrompt / model / temperature / maxTokens 运行时可覆盖
- `src/config/schema.ts`：新增 `extensions.dir` / `skills.dir` 配置（默认 `./extensions`、`./skills`）
- `src/index.ts`（或 CLI 启动路径）：启动时实例化两个 loader

## 11. 待确认项

- [ ] Extension 条目是 `index.ts`（源码）还是 `index.js`（编译产物）？建议运行时只认 `.js`（和 dist 产物一致），测试用 tsx 运行时两者都可
- [ ] Skill 是否允许在运行中热切换？**本轮：否**，只在 `run()` 开始前 apply
- [ ] 是否引入 `extensions.json` / `skills.json` 根清单来显式列出启用项？**本轮：否**，目录即约定

以上待确认后再进入编码。
