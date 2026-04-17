# OpenHermes 优化与功能路线图

## 1. 目标

这份路线图不讨论 "要不要做更多功能"，而是回答两个更实际的问题：

- 当前项目哪些地方最值得先优化
- 哪些新功能最适合基于现有代码继续扩展

原则是：

- 优先做已经有模块基础、但尚未打通的能力
- 优先做能明显提升稳定性、可用性、可维护性的工作
- 不把项目继续做成宽而浅的功能集合

## 2. 当前状态判断

OpenHermes 现在已经具备以下基础：

- Gateway / panel / channels 的外层控制面
- Agent loop、tool registry、subagent 基础
- capability / surface / permission 这一层的初步骨架
- session store、memory manager、learning loop
- budget、audit、insights、voice、context compression 等可复用模块

但当前的主要问题是：

- 一些关键能力已经有类和模块，但还没有接入真实运行链
- 一些模块已经接入，但仍是最小实现
- 控制面、能力层、运行时之间还有不少未打通的地方

这意味着下一阶段最有价值的工作，不是继续横向加功能，而是先把已有能力变成真正可运行的系统能力。

## 3. 优先级总览

### P0：先做基础优化

- 恢复 `typecheck` 清洁状态
- 补齐渠道会话连续性
- 把 context compression 接入真实请求链
- 让 budget / audit / insights 进入持久化和管理面
- 清理死代码和重复 UI 实现

### P1：再做平台能力增强

- 做审批中心和风险操作观察面
- 做运行时洞察面板
- 做插件 / 扩展 / 技能统一 contract
- 做渠道可靠性能力

### P2：最后做体验型新功能

- 语音入口
- Prompt / memory / compression 调试工具
- 更强的插件能力声明和权限声明

## 4. 最值得先优化的部分

### 4.1 工程基线清理

现状：

- `pnpm typecheck` 目前不是干净的
- 仓库里存在未使用导入和类型不对齐问题
- 工程信号不够稳定

涉及模块：

- `src/cli/index.ts`
- `src/gateway/server.ts`

建议：

- 把 `typecheck` 恢复为通过状态
- 把未使用导入、`null` / `undefined` 类型不一致、明显过时的类型接口先清干净

价值：

- 提高重构安全性
- 让后续 capability / runtime / panel 重构更可控

### 4.2 渠道会话连续性

现状：

- `ChannelRegistry` 已经能接收消息并调用 agent
- 但每次处理消息基本还是一次性请求，没有真正把 channel 对话和 session history 绑定起来

涉及模块：

- `src/channels/registry.ts`
- `src/gateway/server.ts`
- `src/core/session/store.ts`

问题：

- 渠道对话上下文延续弱
- 多轮会话体验不稳定
- 很难支持真实长期对话

建议：

- 建立 `channel + peer + thread -> sessionId` 的映射
- 渠道入站时自动拉取 session history
- 回复后把 user / assistant / tool messages 回写到 session
- 支持 thread/topic 级续接

价值：

- 这是渠道接入能否真正可用的核心能力

### 4.3 Context Compression 真正接入运行时

现状：

- 已有 `ContextCompressor`
- 但压缩能力尚未真正进入 `AgentEngine` 或 gateway 请求执行主链

涉及模块：

- `src/core/context/compressor.ts`
- `src/core/context/engine.ts`
- `src/agent/engine.ts`
- `src/gateway/server.ts`

建议：

- 在请求进入 agent 前估算上下文 token
- 在阈值触发时自动压缩历史
- 保留压缩前后统计信息
- 把压缩结果回写 session lineage 或 metadata

价值：

- 明显提升长对话稳定性
- 让 memory / learning 的价值真正体现出来

### 4.4 Budget / Audit / Insights 持久化与面板化

现状：

- `BudgetService`、`AuditService`、`InsightsEngine` 已经存在
- 但 budget / audit 还是内存级
- insights 也没有成为标准的 gateway 管理能力

涉及模块：

- `src/core/budget/service.ts`
- `src/core/audit/service.ts`
- `src/core/insights/engine.ts`
- `src/core/persistence`
- `src/gateway/server.ts`
- `src/gateway/web/panel/app.ts`

建议：

- 把 budget / audit 存到持久化层
- 提供 `/api/budget`、`/api/audit`、`/api/insights`
- 面板展示模型成本、工具失败率、渠道使用、活跃时间、worker 状态

价值：

- 让 OpenHermes 从 "能跑" 升级到 "可运营"

### 4.5 清理死代码和 UI 重复实现

现状：

- 当前主面板入口是 `src/gateway/web/panel/app.ts`
- 同时仓库里还有一份 `src/gateway/web/control-panel.ts`
- 后者看起来已经没有被主流程使用

问题：

- 容易造成维护混乱
- UI 变更时很容易改错地方

建议：

- 删除未接线的旧控制台实现，或明确归档
- 将 `panel/app.ts` 拆出视图模块
- 把 API client / state / view renderer 解耦

价值：

- 降低后续 panel 扩展成本

### 4.6 插件 / 扩展 / 技能机制收敛

现状：

- `plugins`
- `extensions`
- `skills`

目前还是三套平行机制，各自有 loader 和语义

涉及模块：

- `src/plugins/loader.ts`
- `src/plugins/registry.ts`
- `src/extensions/loader.ts`
- `src/skills/loader.ts`

建议：

- 统一成一个 contribution 模型
- `plugin` 作为运行时装载单元
- `skill` 作为 declarative asset
- `extension` 逐步收敛为 plugin 的一种分发形式

价值：

- 避免能力系统长期分叉

## 5. 最值得添加的新功能

### 5.1 审批中心

基础：

- 项目已经有 capability / permission / dangerous tools 方向

建议新增：

- shell / file / process / patch 操作审批队列
- 审批历史
- 拒绝原因
- 一次批准 / 会话批准 / 永久批准

涉及模块：

- `src/core/security`
- `src/gateway/server.ts`
- `src/gateway/web/panel/app.ts`

价值：

- 这会让控制面真正具备 operator-grade 安全能力

### 5.2 运行时观测面板

建议新增：

- 每模型 token / cost
- 每工具调用次数、失败率、平均耗时
- 每渠道状态、最近事件时间、错误统计
- worker / subagent 运行图
- session / learning / feedback 趋势

依赖基础：

- `BudgetService`
- `AuditService`
- `InsightsEngine`
- `ChannelRegistry`
- `AgentWorkerPool`

### 5.3 Prompt / Memory / Compression 调试视图

建议新增：

- 当前实际 system prompt 预览
- memory 注入内容预览
- learning 注入内容预览
- 压缩前后消息差异
- tool visibility 解析结果查看

价值：

- 对 agent 行为调试非常有帮助
- 对 capability/security 层也能形成验证面

### 5.4 语音交互

基础：

- `VoiceManager` 已经存在

建议新增：

- panel 语音输入
- TTS 播放
- 渠道语音消息转写
- 语音回复能力

涉及模块：

- `src/core/voice/voice.ts`
- `src/gateway/web/panel/app.ts`
- `src/channels/*`

价值：

- 是一个很自然的产品增强，而不是完全新起炉灶

### 5.5 渠道可靠性能力

建议新增：

- outbound retry
- rate-limit backoff
- dead-letter queue
- idempotency key
- channel health score

涉及模块：

- `src/channels/base.ts`
- `src/channels/registry.ts`
- 各具体 channel adapter

价值：

- 这类能力不华丽，但决定生产可用性

### 5.6 插件能力声明与权限声明

建议新增：

- plugin manifest 中声明贡献能力
- plugin 声明需要的权限
- runtime 对 plugin 的 capability 进行约束

价值：

- 为未来 workspace plugin / marketplace 奠定边界

## 6. 如果只做 3 件事

如果下一阶段资源有限，优先做这三件：

### 6.1 渠道会话连续性

这是 channels 真正可用的前提。

### 6.2 Context Compression 接入主链

这是 agent 长对话稳定性的关键。

### 6.3 Budget / Audit / Insights 接到 gateway + panel

这是平台从 demo 走向可运营系统的关键。

## 7. 推荐实施顺序

### Phase 1：稳定基础

- 清理 `typecheck`
- 删除/归档旧 panel 实现
- 补会话连续性

### Phase 2：打通运行时

- 接入 context compression
- 打通 budget / audit / insights
- 把这些结果接到 panel

### Phase 3：强化控制面

- 审批中心
- capability 调试视图
- 渠道可靠性能力

### Phase 4：扩展体验

- 语音交互
- 插件 manifest / permission model
- 更丰富的运营视图

## 8. 对当前目录的直接建议

### 建议优先关注的文件

- `src/gateway/server.ts`
- `src/gateway/web/panel/app.ts`
- `src/channels/registry.ts`
- `src/agent/engine.ts`
- `src/core/context/compressor.ts`
- `src/core/budget/service.ts`
- `src/core/audit/service.ts`
- `src/core/insights/engine.ts`
- `src/plugins/loader.ts`
- `src/extensions/loader.ts`
- `src/skills/loader.ts`

### 建议新增的 API

- `GET /api/insights`
- `GET /api/audit`
- `GET /api/budget`
- `POST /api/approvals/:id/approve`
- `POST /api/approvals/:id/deny`
- `GET /api/debug/context`
- `GET /api/debug/capabilities`

## 9. 一句话总结

OpenHermes 下一阶段最值得做的，不是继续加很多横向能力，而是把已经存在的模块真正接进运行链、持久化层和控制面。

先把：

- 会话连续性
- 长上下文压缩
- 成本/审计/洞察

这三件事做实，再往上叠语音、审批中心、插件权限模型，项目会更像一个可长期演进的平台，而不是功能样品集。
