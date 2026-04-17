# OpenHermes 架构

## 1. 分层

```
┌─────────────────────────────────────────────────────────────┐
│  Channels (telegram, ...)    CLI (commander)                │
├─────────────────────────────────────────────────────────────┤
│  Gateway (Hono HTTP + auth)                                 │
├─────────────────────────────────────────────────────────────┤
│  Agent Layer                                                │
│    ├─ AgentEngine (多轮循环 + tool use)                      │
│    ├─ ToolRegistry                                          │
│    └─ ModelAdapter (openai / anthropic / ...)               │
├─────────────────────────────────────────────────────────────┤
│  Core                                                       │
│    ├─ Routing    ├─ Credentials  ├─ Budget                  │
│    ├─ Audit      ├─ Errors       ├─ Memory                  │
│    ├─ Session    ├─ Context      ├─ Insights                │
│    └─ Models (metadata + pricing)                           │
├─────────────────────────────────────────────────────────────┤
│  Plugins (lifecycle + service registry)                     │
│  Extensions (第三方扩展点)    Skills (技能包)                 │
├─────────────────────────────────────────────────────────────┤
│  Storage: sql.js (session / memory 本地持久化)               │
└─────────────────────────────────────────────────────────────┘
```

## 2. 请求数据流（HTTP → LLM）

```
Client → Gateway(/api/sessions, /api/chat)
  → auth 校验
  → Routing.resolve(model, user, tags) → provider + routeId
  → Credentials.pool.acquire(provider) → apiKey
  → Budget.check(session) → 允许/拒绝
  → Agent.run(msg, history) 循环：
       AgentEngine
         → ModelAdapter.chat(req)
         → 若 toolCalls：ToolRegistry.execute → 回灌 tool 消息
         → 否则：finished=true
  → Audit.record(session, usage, cost)
  → Memory.write(insights)
  → Session.append(messages)
  → 返回响应
```

## 3. 关键抽象

### ModelAdapter（`src/agent/adapters/base.ts`）
统一 ChatRequest/ChatResponse，屏蔽各家差异。流式用 `StreamChunk` 增量回调。

### ToolRegistry（`src/agent/tool-registry.ts`）
按名注册，执行错误统一包装成 `{error}` JSON 返回给 LLM。

### Plugin（`src/plugins/types.ts`）
生命周期 `init → start → stop`；通过 `PluginContext.registerService` 暴露能力。

### Extensions vs Skills vs Plugins（本轮引入）

| 概念 | 作用 | 装载时机 |
|---|---|---|
| **Plugin** | 基础能力扩展（新服务 / 新 channel） | 进程启动 |
| **Extension** | 第三方扩展（tools / adapters / channels） | 进程启动时扫描目录 |
| **Skill** | Prompt + Tool 组合的业务技能包 | Agent 按 session 配置按需加载 |

详见 `docs/extensions-skills-design.md`。

## 4. 存储

- `sql.js`：纯 JS SQLite，零原生依赖。
- Session 表：id / createdAt / updatedAt / metadata + messages JSON
- Memory 表：key / value / scope / ttl
- 单个外部 memory provider 限制：避免多 provider 写冲突（见 `src/core/memory/manager.ts`）

## 5. 关键决策

| 决策 | 理由 |
|---|---|
| sql.js 而非 better-sqlite3 | 零 native 编译，Windows/Mac/Linux 一致 |
| 单外部 memory provider | 避免跨 provider 写语义冲突；内建 provider 始终存在 |
| Agent engine 无模型 fallback | 简化逻辑；模型切换上移至路由层 |
| Hono over Express | 更轻量、类型更友好 |

## 6. 扩展方向

- 更多 channel（Discord/Slack/HTTP Webhook）
- 真正的重试/退避（见 `docs/agent-retry-design.md`）
- OTel trace 接入
- 多 region credential 分片
