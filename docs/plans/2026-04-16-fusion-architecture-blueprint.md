# OpenHermes 融合架构蓝图

## 1. 目标定义

OpenHermes 不走 "做成 OpenClaw 的精简版" 或 "做成 Hermes 的 TypeScript 重写版" 这两条单一路线。

目标是：

`OpenHermes = OpenClaw-style platform shell + Hermes-style agent core + unified capability/security layer`

用更具体的话说：

- 借 OpenClaw 的长处，做强 gateway、channels、panel、control plane、surface policy、插件化运行面
- 借 Hermes 的长处，做强 agent loop、toolsets、delegation、memory、learning、approval
- 不保留两套平行中心，而是做成一套统一的装配和执行模型

## 2. 产品边界

OpenHermes 的最终产品形态应该是：

- 一个 TypeScript 为主的统一 AI gateway + agent platform
- 一个能从 panel、CLI、channels、webhook 等多个入口接入的控制面
- 一个带记忆、自学习、子代理、工具治理和安全审批的 agent runtime
- 一套统一 capability contract，承载工具、渠道、模型适配器、技能和扩展

非目标：

- 不追求 1:1 兼容 OpenClaw 的全部 ecosystem
- 不追求 1:1 兼容 Hermes 的全部 Python runtime 细节
- 不保留 "插件 / 扩展 / 技能 / 工具注册" 多套彼此平行且重复的能力系统

## 3. 设计原则

### 3.1 单一控制中心

系统只能有一个真正的总装配中心。

建议由 `Gateway + CapabilityResolver` 共同承担：

- Gateway 负责接入、会话、身份、surface 区分
- CapabilityResolver 负责决定当前请求能看到哪些能力
- AgentRuntime 只负责执行，不直接决定系统暴露面

### 3.2 按层融合，不按功能拼接

不是简单把 OpenClaw 和 Hermes 的模块都塞进仓库，而是按层分工：

- 外层壳子学习 OpenClaw
- 内层 runtime 学习 Hermes
- 中间的 capability/security 层必须自己做统一

### 3.3 工具暴露必须上下文化

工具不应由 `buildRequestTools()` 这种硬编码装配函数直接决定。

工具可见性必须至少由这些上下文共同决定：

- `surface`
- `role`
- `userId`
- `sessionId`
- `channel`
- `toolsets`
- `dangerousTools`
- `sandbox mode`

### 3.4 安全是执行链的一部分，不是旁路查询

权限、审批、路径边界、危险命令检测、沙箱限制都必须进入真正执行链路。

不能停留在：

- 有 `PermissionManager`
- 有 `dangerousTools` 开关
- 有沙箱类
- 但执行路径里没有强制接入

### 3.5 扩展能力统一成一个 contract

长期看，插件、扩展、技能应该共享同一套 capability 模型，而不是各有 loader、各有概念、各有生命周期。

## 4. 目标架构分层

```text
Clients / Channels / Panel / CLI / Webhook
    ->
Gateway / Control Plane
    ->
Request Context + Capability Resolver
    ->
Agent Runtime
    ->
Tool Dispatch + Security Guard + Sandbox
    ->
Capabilities (tools / channels / providers / skills / hooks)
    ->
Persistence (sessions / memory / learning / audit / config)
```

## 5. 五层目标模型

### 5.1 Gateway / Control Plane

职责：

- 接收来自 panel、CLI、channels、webhook 的请求
- 识别 surface 类型
- 绑定 actor / role / session / channel
- 维护配置、状态、面板 API、运行控制

主要对应当前目录：

- `src/gateway`
- `src/channels`
- `src/cli`

应继续吸收的 OpenClaw 能力：

- surface-aware routing
- control plane 的清晰边界
- 面向 channel / http / panel 的不同入口策略

### 5.2 Capability Resolver

这是当前仓库最缺的一层，也是融合是否成功的关键。

职责：

- 从请求上下文生成 "本次可见 capability 集合"
- 合并核心能力、插件能力、workspace 能力
- 叠加 surface policy、role policy、toolset policy、dangerous policy
- 产出最终可执行 registry

建议新增目录：

- `src/capabilities`
- 或 `src/policy`

核心接口建议：

```ts
interface RequestContext {
  surface: "panel" | "cli" | "channel" | "webhook" | "internal";
  role: "admin" | "user" | "guest";
  userId?: string;
  sessionId?: string;
  channel?: string;
  toolsets?: string[];
  dangerousTools?: boolean;
  sandboxMode?: "off" | "workspace" | "strict";
}

interface CapabilityResolver {
  resolve(context: RequestContext): ResolvedCapabilities;
}
```

这层应吸收：

- OpenClaw 的 tool policy pipeline 思路
- Hermes 的 toolsets 思路

### 5.3 Agent Runtime

职责：

- 多轮对话循环
- tool calling
- subagent/delegation
- memory prompt 注入
- learning feedback 回流
- token / retry / interrupt / stream 处理

主要对应当前目录：

- `src/agent`
- `src/core/memory`
- `src/core/learning`

应继续吸收的 Hermes 能力：

- toolsets
- delegation discipline
- approval-aware execution
- richer memory integration
- 更完整的 runtime state

### 5.4 Security Layer

职责：

- RBAC
- dangerous command approval
- path security
- sandbox policy
- pairing / device trust
- per-surface default deny

主要对应当前目录：

- `src/core/security`

这一层不能只做工具类，而要插在真实执行链上：

```text
Gateway request
  -> RequestContext
  -> CapabilityResolver
  -> Tool dispatch
  -> Security guards
  -> Tool execute
```

### 5.5 Capability Runtime

这是统一插件、扩展、技能的最终承载层。

职责：

- 注册 capability contributions
- 提供工具、渠道、模型适配器、技能、hooks、http routes
- 统一 manifest、生命周期和依赖关系

当前目录对应：

- `src/plugins`
- `src/extensions`
- `src/skills`

长期目标：

- `plugins` 作为统一 runtime package 单元
- `skills` 作为 declarative asset
- `extensions` 逐步并入插件 contract，避免长期三套机制并行

## 6. 当前项目与两边上游的职责映射

| 能力层 | 当前 OpenHermes | 更接近谁 | 说明 |
|---|---|---|---|
| Gateway / panel / channels | `src/gateway`, `src/channels` | OpenClaw | 入口和控制面思路更像 OpenClaw |
| Agent loop / memory / learning | `src/agent`, `src/core/memory`, `src/core/learning` | Hermes | 模块语义和目标更像 Hermes |
| Tool exposure model | `buildRequestTools()` | 都不像 | 当前还是装配式硬编码，缺统一中间层 |
| Plugin / extension / skill model | 三套 loader 并存 | OpenClaw + Hermes 都只学到一部分 | 需要统一 contract |
| Security execution model | 有类和开关，但接入偏浅 | 都落后 | 需要真正进入执行链 |

## 7. 目标执行流

### 7.1 标准请求流

```text
Panel / CLI / Channel / Webhook
  -> GatewayServer
  -> build RequestContext
  -> CapabilityResolver.resolve(context)
  -> AgentRuntime.run(context, resolvedCapabilities)
  -> Tool dispatch
  -> SecurityGuard chain
  -> Tool handler
  -> Session/Audit/Memory/Learning persistence
  -> response / stream / reply-back
```

### 7.2 子代理流

```text
Parent agent
  -> delegate request
  -> derive child RequestContext
  -> inherit subset of toolsets/policies
  -> child AgentRuntime
  -> child result summarized back to parent
```

子代理继承规则建议：

- 默认只能继承父上下文的子集
- 不能越权获得父没有的工具
- 默认禁止跨 session 注入类工具
- 默认禁止递归无限 delegation

## 8. 工具治理蓝图

当前问题不是 "工具太多"，而是 "工具治理维度太少"。

目标模型：

### 8.1 工具分三层

- `core tools`
  - todo、memory、web_search、session tools、update_plan
- `operator tools`
  - shell、file_write、apply_patch、process、config、devices
- `surface tools`
  - message、browser、canvas、channel-specific actions

### 8.2 工具暴露的计算顺序

```text
all registered tools
  -> capability-level allowlist
  -> surface default deny
  -> role / RBAC filter
  -> toolset filter
  -> dangerousTools filter
  -> sandbox/path policy filter
  -> final resolved tool registry
```

### 8.3 当前仓库需要的改造

`src/gateway/server.ts` 中的 `buildRequestTools()` 应逐步退化为：

- 只做最终 registry materialization
- 不再承担 policy 决策

真正的决策应迁到：

- `CapabilityResolver`
- `ToolPolicy`
- `SecurityGuardChain`

## 9. 安全模型蓝图

### 9.1 必须落地的原则

- panel 不是天然 admin
- webhook 不是天然 trusted
- channel 消息不是天然可信输入
- 工具权限不能靠前端隐藏或 UI 开关表达

### 9.2 最终安全链

```text
Identity
  -> Role binding
  -> Surface policy
  -> Tool visibility filter
  -> Pre-exec approval / dangerous check
  -> Path security / sandbox policy
  -> Tool execution
  -> Audit log
```

### 9.3 近期待补的缺口

- `PermissionManager` 需要从静态查询变成 request-context aware
- `ToolRegistry.execute()` 需要能接收执行上下文，而不只是 `name + args`
- shell / file / patch / process 需要统一 pre-exec guard
- path boundary 需要成为共享能力，而不是各工具自己决定
- sandbox 需要按平台处理，不应只假设 Unix

## 10. 插件、扩展、技能统一方案

### 10.1 建议的统一术语

- `Plugin`
  - 运行时装载单元
  - 可以贡献 tools、channels、providers、hooks、routes、skills
- `Skill`
  - 一类 declarative asset
  - 主要贡献 prompt、workflow、toolset affinity
- `Extension`
  - 作为过渡概念保留
  - 长期应收敛为 plugin 的一种分发形式，而不是独立系统

### 10.2 建议的统一 manifest

```json
{
  "name": "example-plugin",
  "version": "0.1.0",
  "contributes": {
    "tools": [],
    "channels": [],
    "providers": [],
    "routes": [],
    "skills": [],
    "hooks": []
  }
}
```

### 10.3 当前迁移方向

- `src/plugins` 负责生命周期和 service registry
- `src/extensions` 逐步迁移到 plugin contribution model
- `src/skills` 保留为资产目录，但加载入口应被统一 runtime 托管

## 11. 目录演进建议

不是立即大重构，而是分两步：

### 11.1 先补中间层

保持现有目录，大致新增：

```text
src/
  capabilities/
    resolver.ts
    context.ts
    tool-policy.ts
    surface-policy.ts
  security/
    guard-chain.ts
    dangerous.ts
    path-policy.ts
```

### 11.2 再收敛能力系统

第二阶段考虑把：

- `plugins`
- `extensions`
- `skills`

收敛为：

```text
src/capabilities/
  runtime/
  plugins/
  skills/
```

## 12. 分阶段实施路线

### Phase 1: 建立 CapabilityResolver

目标：

- 把工具暴露从 `buildRequestTools()` 拆出来
- 引入 `RequestContext`
- 不同 surface 返回不同工具集合

完成标志：

- panel、channel、webhook、cli 能拿到不同的 resolved tool set
- 不再在执行 guard 中硬编码 `"admin"`

### Phase 2: 引入 Hermes-style toolsets + approval

目标：

- 增加 toolset 解析层
- 为 shell/file/patch/process 接入统一审批和风险检查
- 增加路径边界校验

完成标志：

- 高危工具的可见性和可执行性都能被上下文控制
- 审批进入真实执行链

### Phase 3: 统一插件 / 扩展 / 技能 contract

目标：

- 统一 manifest
- 统一 contribution registration
- 把 extension loader 变成 plugin runtime 的一种入口

完成标志：

- 新增能力时不再纠结 "到底写插件、扩展还是技能"

### Phase 4: 深化 Hermes-style runtime

目标：

- memory prefetch / sync 更深地接入 prompt/runtime
- delegation 继承 policy/toolsets
- learning loop 与 session/memory 更紧密耦合

完成标志：

- 记忆、自学习、子代理不再是旁路功能

### Phase 5: 吸收 OpenClaw-style control plane 能力

目标：

- 更清晰的 surface policy
- 更丰富的 control panel/runtime state
- 更完整的 channel/control plane 管理

完成标志：

- gateway 真正成为平台控制面，而不是简单 REST 包装层

## 13. 当前最重要的三个架构决策

### 决策一：不再让 `server.ts` 同时负责装配、授权和暴露

`server.ts` 应该保留为 gateway/controller 层，不再继续承担系统中枢的所有责任。

### 决策二：先统一 capability/security 中间层，再继续加功能

如果继续直接加 channels、tools、skills，项目会越来越像功能合集，越来越难收敛。

### 决策三：OpenHermes 要形成自己的中心抽象

这个抽象不是 OpenClaw 的 gateway，也不是 Hermes 的 `AIAgent`，而是：

`RequestContext -> CapabilityResolver -> AgentRuntime -> SecurityGuardChain`

这条链才是 OpenHermes 的独立内核。

## 14. 对当前代码库的直接指导

短期内优先看这些文件：

- `src/gateway/server.ts`
- `src/agent/tool-registry.ts`
- `src/core/security/permissions.ts`
- `src/plugins/registry.ts`
- `src/extensions/loader.ts`
- `src/skills/loader.ts`
- `src/core/memory/manager.ts`
- `src/core/learning/loop.ts`

优先改造顺序建议：

1. `RequestContext` 和 `CapabilityResolver`
2. `ToolRegistry.execute()` 的上下文化执行接口
3. `SecurityGuardChain`
4. `toolsets + approval + path policy`
5. `plugin/extension/skill` contract 收敛

## 15. 一句话总结

OpenHermes 不该是 OpenClaw 和 Hermes 的折中版，而应该是：

一个以 OpenClaw 风格 control plane 为外壳、以 Hermes 风格 agent runtime 为内核、以统一 capability/security layer 为中枢的新系统。
