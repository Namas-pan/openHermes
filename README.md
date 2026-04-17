# OpenHermes

> Unified AI Gateway & Agent Platform — 合并 OpenClaw 与 Hermes 精华。

OpenHermes 是一个面向多模型、多渠道的统一 AI 网关与 Agent 平台。它在网关层统一路由、凭证、预算、审计、记忆、上下文压缩；在 Agent 层提供可插拔的工具、扩展与技能机制。

## 特性

- **多模型网关**：OpenAI 与 Anthropic 适配器开箱即用，统一 ChatRequest/ChatResponse 协议
- **路由解析**：按模型、用户、标签多维匹配
- **凭证池**：按 key 轮询 / 配额 / 错误冷却
- **预算 & 审计**：按会话/用户追踪 token 与费用
- **Session & Memory**：基于 sql.js 的本地会话与记忆存储，支持单个外部 memory provider
- **上下文压缩**：超长对话自动压缩
- **插件系统**：生命周期（init/start/stop）、依赖解析、服务注册
- **扩展 & 技能**：第三方扩展装载 + 技能包按需加载（见 `docs/extensions-skills-design.md`）
- **Channels**：Telegram（更多渠道见 `docs/architecture.md` 扩展点）
- **CLI**：配置校验、启动、诊断

## 快速上手

```bash
# 安装
pnpm install

# 类型检查 & 测试
pnpm typecheck
pnpm test

# 开发模式
pnpm dev

# 构建
pnpm build
```

### 最小配置 `config.json5`

```json5
{
  gateway: { port: 8787, authToken: "change-me" },
  credentials: {
    openai: [{ key: "sk-..." }],
    anthropic: [{ key: "sk-ant-..." }],
  },
  routing: [
    { match: { model: "gpt-4o*" }, provider: "openai" },
    { match: { model: "claude-*" }, provider: "anthropic" },
  ],
}
```

```bash
openhermes start --config ./config.json5
```

## 目录结构

```
src/
├── agent/          # Agent 执行引擎、工具注册表、模型适配器
├── channels/       # 外部渠道接入（telegram/...）
├── cli/            # 命令行入口
├── config/         # 配置加载与 schema
├── core/           # 网关核心（路由/凭证/预算/审计/会话/记忆/...）
├── gateway/        # HTTP 网关（Hono）
├── plugins/        # 插件注册表与加载器
├── extensions/     # 扩展加载机制（类型与 loader）
├── skills/         # 技能加载机制（类型与 loader）
└── utils/          # 工具方法
extensions/         # 第三方扩展目录（运行时扫描）
skills/             # 技能包目录（运行时扫描）
docs/               # 设计与架构文档
tests/              # Vitest 测试
```

## 文档

- [架构](docs/ARCHITECTURE.md)
- [补缺方案](docs/gap-fill-plan.md)
- [Agent 测试设计](docs/agent-testing.md)
- [Agent 重试设计](docs/agent-retry-design.md)
- [扩展与技能 RFC](docs/extensions-skills-design.md)
- [CI 设计](docs/ci-design.md)

## 环境要求

- Node.js ≥ 22
- 包管理器：pnpm

## 测试与质量

- 单元测试：`pnpm test`（vitest）
- 类型检查：`pnpm typecheck`
- CI：GitHub Actions 自动跑 typecheck + test（见 `.github/workflows/ci.yml`）

## License

MIT
