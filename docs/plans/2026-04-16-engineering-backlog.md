# OpenHermes 工程 Backlog

## 1. 用法

这份 Backlog 是从以下两份文档继续拆出来的执行清单：

- `docs/plans/2026-04-16-fusion-architecture-blueprint.md`
- `docs/plans/2026-04-16-optimization-and-feature-roadmap.md`

目标不是再讲方向，而是直接给出：

- 建议 issue 标题
- 优先级
- 涉及模块
- 前置依赖
- 验收标准

适合直接拿去建 issue、排迭代、拆 PR。

## 2. 排期建议

### Milestone 1：基础恢复

- Issue 01: 清理 `typecheck`
- Issue 02: 渠道会话连续性
- Issue 03: Context Compression 接入主链

### Milestone 2：平台可运营

- Issue 04: Budget 持久化与 API
- Issue 05: Audit 持久化与 API
- Issue 06: Insights API 与面板接入
- Issue 07: Panel 清理与模块化

### Milestone 3：控制面增强

- Issue 08: 审批中心
- Issue 09: Capability 调试视图
- Issue 10: 渠道可靠性能力

### Milestone 4：能力系统收敛

- Issue 11: 插件 / 扩展 / 技能统一 contract
- Issue 12: 插件权限声明

### Milestone 5：体验增强

- Issue 13: 语音入口
- Issue 14: Prompt / Memory / Compression 调试台

## 3. Backlog 明细

### Issue 01

标题：

`工程基线恢复：修复当前 typecheck 失败并清理过时导入`

优先级：

`P0`

目标：

- 恢复 `pnpm typecheck` 通过
- 清理明显的未使用导入和类型不一致
- 为后续重构建立干净基线

涉及文件：

- `src/cli/index.ts`
- `src/gateway/server.ts`
- 其他被 `tsc` 报错的文件

前置依赖：

- 无

验收标准：

- `pnpm typecheck` 通过
- 没有新增 `@ts-ignore`
- 没有为绕过类型问题引入弱化类型的回退写法

建议 PR 范围：

- 只做类型修复和死代码清理

### Issue 02

标题：

`渠道会话连续性：建立 channel peer/thread 到 session 的稳定映射`

优先级：

`P0`

目标：

- 渠道入站消息能够持续复用已有 session
- 多轮对话历史进入 agent 执行上下文
- 回复结果回写 session store

涉及文件：

- `src/channels/registry.ts`
- `src/channels/base.ts`
- `src/core/session/store.ts`
- `src/gateway/server.ts`

建议改动：

- 建立 `channelId + userId + chatId + thread` 到 `sessionId` 的映射策略
- 渠道消息进来时自动拉取最近历史
- 支持同频道不同 thread/topic 隔离
- 为 outbound reply 记录关联 session

前置依赖：

- Issue 01

验收标准：

- 同一用户在同一会话线程连续发消息时复用相同 session
- agent 执行时可以读取该 session 最近历史
- session 中能看到 user / assistant 消息追加
- 至少补 1 组渠道连续会话测试

建议 PR 拆法：

- 第一个 PR 只做 session key 解析与 history 注入
- 第二个 PR 补 thread/topic 级支持

### Issue 03

标题：

`长上下文支持：将 ContextCompressor 接入 AgentEngine 真实执行链`

优先级：

`P0`

目标：

- 当历史过长时自动压缩上下文
- 将压缩从“存在模块”变成“真实运行能力”

涉及文件：

- `src/agent/engine.ts`
- `src/core/context/compressor.ts`
- `src/core/context/engine.ts`
- `src/gateway/server.ts`

建议改动：

- 在 agent 执行前估算 token
- 在阈值触发时执行压缩
- 保留压缩前后 token 统计
- 让 session metadata 能反映压缩发生过

前置依赖：

- Issue 01
- 与 Issue 02 强关联

验收标准：

- 长 history 请求会触发压缩
- 压缩后 agent 仍能继续完成任务
- 压缩信息可在结果或 session metadata 中看到
- 补 1 组超长上下文测试

### Issue 04

标题：

`Budget 服务持久化：将预算状态从内存迁移到数据库`

优先级：

`P1`

目标：

- budget 不随进程重启丢失
- 能按 agent / budgetId 查询状态和消费记录

涉及文件：

- `src/core/budget/service.ts`
- `src/core/persistence/database.ts`
- `src/core/budget/types.ts`
- `src/gateway/server.ts`

建议改动：

- 增加预算表和记录表
- 提供 create/getStatus/record/list 的数据库实现
- 保留当前 service API，但替换底层存储

前置依赖：

- Issue 01

验收标准：

- 重启后 budget 状态仍在
- 能按 budgetId 查询历史记录
- 有数据库迁移或表初始化逻辑

### Issue 05

标题：

`Audit 服务持久化：为工具调用与审批事件建立可查询审计日志`

优先级：

`P1`

目标：

- audit 记录不再只是内存数组
- 关键操作能形成持久化审计链

涉及文件：

- `src/core/audit/service.ts`
- `src/core/persistence/database.ts`
- `src/gateway/server.ts`
- `src/agent/tool-registry.ts`
- `src/core/security/*`

建议改动：

- 增加 audit table
- 将 tool 执行、审批、拒绝、成本记录写入 audit
- 提供 query/stats API

前置依赖：

- Issue 01
- 最好在 Issue 04 后做

验收标准：

- 至少 tool execution 和 approval event 能入库
- 能按 sessionId / toolName / 时间窗口查询
- 提供统计输出

### Issue 06

标题：

`Insights 管理面：开放 /api/insights 并在 Panel 展示核心运营指标`

优先级：

`P1`

目标：

- 将 `InsightsEngine` 接入实际 API
- 在 panel 中展示 session、tool、model、platform 使用情况

涉及文件：

- `src/core/insights/engine.ts`
- `src/gateway/server.ts`
- `src/gateway/web/panel/app.ts`

前置依赖：

- Issue 02
- Issue 04/05 至少完成其一更好

验收标准：

- 新增 `GET /api/insights`
- panel 能展示 overview / model breakdown / tool breakdown
- 无数据时有空状态展示

### Issue 07

标题：

`Panel 技术债清理：归档旧 control-panel 并拆分 panel/app.ts`

优先级：

`P1`

目标：

- 消除重复 UI 实现
- 降低单文件 panel 维护成本

涉及文件：

- `src/gateway/web/panel/app.ts`
- `src/gateway/web/control-panel.ts`

建议改动：

- 删除未使用的旧控制台实现，或移入 archive
- 将 `panel/app.ts` 拆成至少：
  - API client
  - state
  - view sections

前置依赖：

- Issue 01

验收标准：

- 项目只保留一套在线使用的 control panel 实现
- 面板主入口文件显著缩小
- 至少一个子视图被拆出单独模块

### Issue 08

标题：

`审批中心：为 shell/file/process/patch 接入统一审批队列`

优先级：

`P1`

目标：

- 高风险操作可以进入待审批队列
- operator 可在 panel 批准或拒绝

涉及文件：

- `src/core/security`
- `src/gateway/server.ts`
- `src/gateway/web/panel/app.ts`
- `src/agent/tools/shell-tool.ts`
- `src/agent/tools/file-*.ts`
- `src/agent/tools/apply-patch-tool.ts`
- `src/agent/tools/process-tool.ts`

建议改动：

- 定义 approval request schema
- 工具执行前进入审批流程
- 支持 approve once / session / always

前置依赖：

- Issue 05 强相关

验收标准：

- 能看到 pending approvals
- 未审批前工具不能继续执行
- 批准后工具可继续，拒绝后有明确结果

### Issue 09

标题：

`Capability 调试视图：展示当前请求可见工具、权限过滤和 surface 过滤结果`

优先级：

`P1`

目标：

- 帮助调试 capability / permission / surface policy
- 降低后续安全与工具治理的排障成本

涉及文件：

- `src/capabilities/resolver.ts`
- `src/gateway/server.ts`
- `src/gateway/web/panel/app.ts`

建议改动：

- 新增 debug API，返回：
  - visibleToolNames
  - excludedByTier
  - excludedBySurface
  - excludedByPermission
- 支持按 `surface` / `role` 模拟查看

前置依赖：

- 无，建议在 capability 层稳定后做

验收标准：

- 至少 panel 可查看不同上下文的 capability 解析结果

### Issue 10

标题：

`渠道可靠性：为 outbound send/reply 增加重试、限流退避和错误状态跟踪`

优先级：

`P1`

目标：

- 增强多渠道运行稳定性
- 让 channel errors 不再只是控制台日志

涉及文件：

- `src/channels/base.ts`
- `src/channels/registry.ts`
- 各 `src/channels/*.ts`

建议改动：

- 增加统一 retry/backoff 策略
- 记录最近错误
- 为 channel 提供健康状态和失败计数

前置依赖：

- Issue 02

验收标准：

- channel reply/send 失败时有统一重试策略
- 面板能看到最近错误与连接状态

### Issue 11

标题：

`能力系统收敛：统一 plugin / extension / skill 的 contribution contract`

优先级：

`P2`

目标：

- 避免三套能力装载机制长期并存
- 形成统一贡献模型

涉及文件：

- `src/plugins/*`
- `src/extensions/*`
- `src/skills/*`

建议改动：

- 设计统一 manifest
- plugin 作为 runtime unit
- skill 作为 declarative asset
- extension 逐步迁移到 plugin contract

前置依赖：

- Issue 07
- 最好在 capability 层稳定后推进

验收标准：

- 新增能力时有清晰单一路径
- 文档明确说明三者关系和迁移策略

### Issue 12

标题：

`插件权限声明：为插件贡献能力增加 capability 和 permission 声明`

优先级：

`P2`

目标：

- 让插件不再默认获得全部运行时能力
- 为后续 marketplace/workspace plugin 做准备

涉及文件：

- `src/plugins/types.ts`
- `src/plugins/registry.ts`
- `src/capabilities/*`
- `src/core/security/*`

前置依赖：

- Issue 11

验收标准：

- 插件 manifest 能声明所需权限
- runtime 能根据声明限制其贡献能力

### Issue 13

标题：

`语音交互：将 VoiceManager 接入 panel 与渠道语音消息流`

优先级：

`P2`

目标：

- 提供语音输入与语音回复能力

涉及文件：

- `src/core/voice/voice.ts`
- `src/gateway/server.ts`
- `src/gateway/web/panel/app.ts`
- 相关 channel adapters

前置依赖：

- 无强依赖

验收标准：

- panel 至少支持文本转语音播放
- 至少一个入口支持语音转写

### Issue 14

标题：

`Agent 调试台：展示 system prompt、memory 注入、learning 注入与 compression 结果`

优先级：

`P2`

目标：

- 为 agent 行为调试提供可视化观察面

涉及文件：

- `src/agent/engine.ts`
- `src/core/memory/manager.ts`
- `src/core/learning/loop.ts`
- `src/core/context/compressor.ts`
- `src/gateway/server.ts`
- `src/gateway/web/panel/app.ts`

前置依赖：

- Issue 03
- 建议在 Issue 06/09 后做

验收标准：

- 可查看某次请求的：
  - system prompt 组合结果
  - memory 注入段
  - learning 注入段
  - compression 前后摘要

## 4. 建议 Issue 标题汇总

- `工程基线恢复：修复当前 typecheck 失败并清理过时导入`
- `渠道会话连续性：建立 channel peer/thread 到 session 的稳定映射`
- `长上下文支持：将 ContextCompressor 接入 AgentEngine 真实执行链`
- `Budget 服务持久化：将预算状态从内存迁移到数据库`
- `Audit 服务持久化：为工具调用与审批事件建立可查询审计日志`
- `Insights 管理面：开放 /api/insights 并在 Panel 展示核心运营指标`
- `Panel 技术债清理：归档旧 control-panel 并拆分 panel/app.ts`
- `审批中心：为 shell/file/process/patch 接入统一审批队列`
- `Capability 调试视图：展示当前请求可见工具、权限过滤和 surface 过滤结果`
- `渠道可靠性：为 outbound send/reply 增加重试、限流退避和错误状态跟踪`
- `能力系统收敛：统一 plugin / extension / skill 的 contribution contract`
- `插件权限声明：为插件贡献能力增加 capability 和 permission 声明`
- `语音交互：将 VoiceManager 接入 panel 与渠道语音消息流`
- `Agent 调试台：展示 system prompt、memory 注入、learning 注入与 compression 结果`

## 5. 一句话建议

如果只安排一个短迭代，建议只做：

1. Issue 01
2. Issue 02
3. Issue 03

这三项完成后，OpenHermes 会从 "已经有很多模块" 变成 "核心主链开始真正可用"。
