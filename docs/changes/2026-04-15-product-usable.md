# 变更文档：让产品"作为日常工具可用"

- 日期：2026-04-15
- 目标：在现有基础上把 Skills / Sessions / Pairing / Extensions 四块接通，使 Control Panel 对一个普通用户而言"像个正常产品"，不再是只有聊天框。
- 非目标：不做全功能管理后台（tools 编辑、learning 闭环可视化、voice / browser / device / insights 的 UI —— 留到后续专项）。

---

## 1. 范围（四个小闭环）

| 闭环 | 用户能做什么 | 涉及层 |
|---|---|---|
| **A. 聊天 + 技能选择** | 在聊天页从下拉里选技能，看得到技能描述，对话生效 | Panel UI + 既有 `/api/skills` + `/api/chat` |
| **B. 聊天 + 会话管理** | 看历史会话列表，点击加载继续聊，新建会话，删除会话 | SessionStore 加方法 + 新 API + Panel UI |
| **C. 配对审批** | Panel 里看到 pending 请求，一键批准/拒绝 | 既有 API + Panel UI |
| **D. 扩展可见** | 侧栏能看到已加载的 Extensions（只读） | 既有 `/api/extensions` + Panel UI |

全局不做：tools 编辑、learning、voice、browser、device、insights、workers 深度交互、权限细粒度编辑。

---

## 2. 后端改动

### 2.1 SessionStore 新增方法（`src/core/session/store.ts`）

```ts
listSessions(opts?: { userId?: string; limit?: number; offset?: number }): Session[]
deleteSession(id: string): boolean
```

- `listSessions` 默认按 `startedAt DESC`，limit 默认 100。
- `deleteSession` 级联删除 messages（如果 schema 无外键，手动删 messages 表同 sessionId 行）。

### 2.2 Gateway 新端点（`src/gateway/server.ts`）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/sessions` | 列表（支持 `?userId=&limit=&offset=`）|
| DELETE | `/api/sessions/:id` | 删除单个会话 |
| GET | `/api/skills/:name` | 单个技能详情：name / version / description / systemPrompt / tools 白名单 / model 覆盖。**不返回**敏感字段。|
| GET | `/api/extensions` | 已有，UI 接上即可（无需改） |

`/api/chat` 已经接受 `skill` 和 `sessionId` 参数，不动。

### 2.3 Skill 详情：`SkillLoader` 需要吐出完整对象

目前 `/api/skills` 只吐 name/version/description。`GET /api/skills/:name` 直接取 `skillLoader.get(name)` 返回完整 `SkillManifest`（过滤掉可能的文件路径字段，保留 name/version/description/systemPrompt/tools/model/temperature/maxTokens）。

---

## 3. 前端改动（`src/gateway/web/panel/app.ts`）

### 3.1 聊天页重做

- 顶部栏新增两个下拉：
  - **会话**：展示"新会话 + 最近 10 个会话"（拉 `/api/sessions?limit=10`），切换后 `sessionId` 变更，自动加载 `/api/sessions/:id/messages`，渲染到 `chatHistory`。
  - **技能**：拉 `/api/skills`，"无技能" + 技能列表。选中后发 `/api/chat` 时带 `skill` 字段。
- 新增"新会话"按钮（清空 `sessionId` 和 `chatHistory`）。

### 3.2 会话管理页重做（原 `renderSessions` 占位）

- 表格：标题（`title`，无则显示截断的首条消息）/ 模型 / 消息数 / 开始时间 / 操作（加载 / 删除）
- "加载"跳转到聊天 tab 并切换 session
- "删除"带二次确认（`confirm()` 即可）
- 分页：简单"加载更多"按钮
- 搜索：头部带关键词输入，走 `/api/search`

### 3.3 技能页加详情

- 现有技能卡片加"查看详情"按钮
- 点击后展开一个 inline 折叠面板（不开模态，保持单页简单），显示 `GET /api/skills/:name` 返回的 systemPrompt（`<pre>`）、tools 白名单、model 覆盖参数。

### 3.4 配对页重做

- 上半部分保留"创建配对请求"表单
- 下半新增"待审批请求"表格（拉 `/api/pairing/pending`）：
  - 列：code / platform / platformUserId / displayName / 创建时间 / 操作（批准 / 拒绝）
  - 批准调用 `POST /api/pairing/approve/:id`（role 默认 `user`）
  - 拒绝调用 `POST /api/pairing/reject/:id`
  - 操作后刷新列表

### 3.5 Extensions 新 tab

- 侧栏"智能"组加 `extensions` 按钮
- 拉 `/api/extensions`，卡片网格展示：name / version / description / status
- 无则显示"未加载任何扩展"

---

## 4. 不改动 / 边界

- 不改 openhermes.json5 结构
- 不改 SkillManifest / Session 类型
- 不改 agent 执行逻辑
- 不做跨设备同步
- 不做消息流式 UI（SSE 先留到下一轮，目前聊天仍是 request/response）

---

## 5. 实施顺序

1. SessionStore 加 `listSessions` + `deleteSession`
2. Gateway 加 `GET /api/sessions` / `DELETE /api/sessions/:id` / `GET /api/skills/:name`
3. Panel：Chat 页加 session 选择器 + skill 选择器 + "新会话"按钮
4. Panel：Sessions 页做成真实列表
5. Panel：Skills 页加详情展开
6. Panel：Pairing 页加 pending 审批区
7. Panel：侧栏加 Extensions，做只读列表
8. `pnpm typecheck && pnpm build && pm2 restart openhermes`

---

## 6. 风险

- `deleteSession` 级联删 messages 时如果 schema 有其它引用（如 tool_calls 表），可能留孤儿行。**先确认**：查 `src/core/session/store.ts` 的表结构与外键。若有关联表，级联或先删从表。
- 大量会话时 `/api/sessions` 无分页会拖慢首屏；默认限 100 够用，后续加分页。
- 删除操作无回收站，误删直接丢。加二次确认足矣。

---

## 7. 验证清单

- [ ] `pnpm typecheck` 仅保留预存在的 onboard 错误
- [ ] `pnpm build` 通过
- [ ] 聊天页能从下拉切换会话，历史消息正确加载
- [ ] 选技能后 `/api/chat` 请求带 `skill` 字段（Network 验证）
- [ ] 会话列表支持删除，消息也被清
- [ ] 技能详情面板展开能看到 systemPrompt
- [ ] Pairing 发起请求后立即出现在 pending 表
- [ ] 点击批准后对应记录消失，走 `/api/pairing/approve` 200
- [ ] Extensions tab 能列出已加载扩展
