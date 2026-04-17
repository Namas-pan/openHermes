# 变更文档：通道管理真正可用化

- 日期：2026-04-15
- 目标：把 Control Panel 的"通道管理"从硬编码平台列表变成**能看实时状态 + 能启停 + 能改配置**的真控制面板

---

## 1. 背景

现状：
- `src/channels/registry.ts` 已有 `register/unregister/startAll/stopAll`，每个 adapter 有 `isConnected()`、`start(handler)`、`stop()`。
- CLI 启动时按 `openhermes.json5` 里 `config.channels.*` 加载并启动通道。
- **Gateway 无任何 `/api/channels` 管理端点**；Panel 的通道 tab 是硬编码 20 个平台名，纯装饰。
- 已有 `POST /api/channels/webhook` 是外部回调入口，不是管理接口。

## 2. 本次范围

### 2.1 Registry 补齐查询 API（`src/channels/registry.ts`）

新增方法（保持向后兼容）：

```ts
listChannels(): Array<{ id: string; type: string; connected: boolean; lastError?: string; lastEventAt?: number }>
getChannel(id: string): ChannelAdapter | undefined
startChannel(id: string): Promise<void>
stopChannel(id: string): Promise<void>
```

- `id` 用注册时的 key（比如 `"telegram"`）；`type` 从 adapter 实例的 `kind` 或注册时传入。
- `lastError`、`lastEventAt` 新增内部 map，由 handler 回调（`error` / `connected` / `message` 事件）更新。

### 2.2 Gateway 新增 REST 端点（`src/gateway/server.ts`）

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/api/channels` | 返回 `listChannels()` 结果 |
| POST | `/api/channels/:id/start` | 启动指定通道（若已连接，幂等返回 200） |
| POST | `/api/channels/:id/stop` | 停止指定通道 |
| GET | `/api/channels/:id` | 返回该通道详情（含当前配置字段的脱敏副本 —— API Key 只返回 `***xxxx`） |

**不做**（本轮范围之外）：
- 运行时写 `openhermes.json5` 改配置（风险大，留到下一轮）
- 动态新增/删除通道实例
- 消息历史浏览

### 2.3 服务鉴权

所有 `/api/channels/*` 管理端点与 `/api/chat` 共用现有 `X-Service-Token` 校验（已在 Panel 带上）。

### 2.4 Control Panel UI（`src/gateway/web/panel/app.ts`）

替换 `renderChannels()`，从硬编码列表改为拉 `/api/channels`：

- 列表展示每个通道：`id` + `type` + 连接状态 badge（绿=connected / 红=error / 灰=stopped）+ 最后事件时间 + `lastError`（若有）
- 每行提供"启动 / 停止"按钮，调用 start/stop 端点后刷新
- 无数据时显示空态："配置文件中暂未启用任何通道"
- 错误态显示 `lastError`（灰底小字）
- 顶部加"刷新"按钮；可选：5s 轮询

### 2.5 类型安全

- `ChannelAdapter` 接口增加可选 `kind: string`（大部分 adapter 已有隐式命名，统一显式化）。
- Registry 内部用 `Map<string, { adapter: ChannelAdapter; connected: boolean; lastError?: string; lastEventAt?: number }>`。

## 3. 不动 / 边界

- 不改 `openhermes.json5` 结构。
- 不改 adapter 自身实现。
- 不引入 WebSocket 推送（先用按需刷新 + 可选轮询）。
- 不做配置热更新。

## 4. 风险

- `startChannel` / `stopChannel` 调用期间 adapter 抛错：用 try/catch 捕获，记到 `lastError` 返回 500 + 错误信息。
- 并发 start/stop：简单 promise lock 保护（Map 存 in-flight promise）。
- Panel 在无 serviceToken 时调用会 401：现有 token 注入已可用，不额外处理。

## 5. 验证

- [ ] `pnpm typecheck` 通过
- [ ] `pnpm build` 通过
- [ ] `pm2 restart openhermes` 后 `GET /api/channels` 返回已配置通道列表
- [ ] 未配置任何通道时返回 `[]`，Panel 显示空态
- [ ] 点击"停止"telegram 后 `isConnected()` 变 false，再"启动"恢复
- [ ] 手动把 telegram token 改错后 `lastError` 能在 UI 展示

## 6. 回滚

- Registry 新增方法无依赖、无副作用 —— 保留无害。
- Gateway 新增路由：删 5 个 `app.get/post` 即可。
- Panel：`git` 式回滚 `renderChannels()` 函数单体。
