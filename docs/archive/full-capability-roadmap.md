# OpenHermes 全能化总体规划

> 目标：融合 OpenClaw（通道之王）+ Hermes（学习之王）的全部优势，构建全栈 AI Agent 平台。
>
> 日期：2026-04-14
> 版本：v1.0

---

## 一、愿景定位

OpenHermes = **全栈 AI Agent 平台**，一个自托管的可扩展系统，具备：

- **20+ 消息通道**：覆盖所有主流聊天平台（OpenClaw 级别）
- **自改进学习闭环**：Agent 从经验中自动创建和优化 Skill（Hermes 级别）
- **原生设备节点**：macOS/iOS/Android 客户端，暴露设备级能力
- **随处部署**：6 种终端后端，从本地到无服务器
- **企业级基础设施**：多模型路由、凭证池、预算控制、审计日志、成本分析（OpenHermes 已有优势）

---

## 二、待补齐的 12 项能力

| # | 能力 | 来源 | 当前状态 | 目标 |
|---|------|------|----------|------|
| 1 | 消息通道 20+ | OpenClaw | 2 个（Telegram + Webhook） | 20+ 平台 |
| 2 | 设备节点 | OpenClaw | 无 | macOS/iOS/Android 原生客户端 |
| 3 | 语音交互 | OpenClaw | 无 | 语音唤醒 + TTS + 连续语音模式 |
| 4 | 自改进学习 | Hermes | 无 | 完整自学习闭环 |
| 5 | 浏览器控制 | OpenClaw | Canvas HTML 渲染 | CDP 控制 Chrome |
| 6 | 终端后端 | Hermes | 仅本地 | 6 种后端 |
| 7 | 部署灵活性 | Hermes | 本地 Node.js | 随处运行 |
| 8 | Web UI | 两者 | 嵌入式基础 HTML | 完整 Control UI |
| 9 | 持久化 | 内部 | 部分内存态 | 全量 SQLite 持久化 |
| 10 | 搜索能力 | Hermes | LIKE 查询 | FTS5 + LLM 摘要 |
| 11 | 安全模型 | OpenClaw | Token 认证 | DM 配对 + Docker 沙箱 + 权限模型 |
| 12 | 子 Agent 终止 | 两者 | 状态标记 | 进程级隔离和终止 |

---

## 三、Phase 划分

```
Phase 4 — 基础加固（持久化 + 搜索 + 安全 + 子Agent终止）
Phase 5 — 通道扩展（20+ 消息通道 + 富媒体消息）
Phase 6 — 智能中枢（自改进学习 + FTS5 搜索增强）
Phase 7 — 浏览器 + 语音（CDP 浏览器控制 + 语音交互）
Phase 8 — 部署体系（6 种终端后端 + Web UI）
Phase 9 — 设备节点（macOS/iOS/Android 原生客户端 + Node SDK）
```

---

## 四、Phase 4 — 基础加固

### 4.1 全量 SQLite 持久化

**问题**：BudgetService、AuditService、MemoryManager、TodoStore 均为内存实现，重启丢失。

**设计**：

```
src/core/persistence/
  database.ts          -- 统一数据库管理器（sql.js 单例）
  budget-store.ts      -- 替换 BudgetService 内存实现
  audit-store.ts       -- 替换 AuditService 内存实现
  memory-store.ts      -- 替换 BuiltinMemoryProvider Map 实现
  todo-store.ts        -- 升级 TodoStore 支持可选持久化
```

**Schema 扩展**（在 `session/schema.ts` 的 `FUTURE_TABLES_SQL` 基础上激活）：

```sql
-- 已预留的表
CREATE TABLE IF NOT EXISTS budgets (...);         -- 激活
CREATE TABLE IF NOT EXISTS audit_log (...);       -- 激活
CREATE TABLE IF NOT EXISTS shared_knowledge (...);-- 激活

-- 新增表
CREATE TABLE IF NOT EXISTS memory_entries (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,        -- 'environment' | 'preference' | 'skill' | 'conversation'
  key TEXT NOT NULL,
  content TEXT NOT NULL,
  embedding BLOB,                -- 可选向量，用于语义搜索
  source TEXT,                   -- 'agent' | 'user' | 'system'
  session_id TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  expires_at TEXT,               -- 可选过期时间
  UNIQUE(category, key)
);

CREATE TABLE IF NOT EXISTS todo_items (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,      -- 关联会话
  content TEXT NOT NULL,
  status TEXT DEFAULT 'pending', -- pending | in_progress | completed
  active_form TEXT,
  parent_id TEXT,                -- 子任务层级
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS skill_versions (
  id TEXT PRIMARY KEY,
  skill_name TEXT NOT NULL,
  version INTEGER DEFAULT 1,
  prompt TEXT NOT NULL,
  tools TEXT,                    -- JSON 数组
  model TEXT,
  metadata TEXT,                 -- JSON
  created_at TEXT DEFAULT (datetime('now')),
  source TEXT DEFAULT 'manual',  -- manual | auto_created | auto_improved
  performance_score REAL,        -- 使用效果评分
  UNIQUE(skill_name, version)
);
```

**Database 管理器**：

```typescript
// src/core/persistence/database.ts
export class Database {
  private static instance: Database | null = null;
  private db: DatabaseApi;
  private dbPath: string;

  static async create(dbPath?: string): Promise<Database>;
  getDb(): DatabaseApi;
  async save(): void;
  async close(): void;

  // 事务支持
  transaction<T>(fn: () => T): T;
}
```

**迁移策略**：各 Service 从构造函数接收 `Database` 实例，在内存实现外增加 SQLite 后端。支持渐进迁移——如果 Database 未提供则回退到内存实现。

### 4.2 FTS5 全文搜索

**问题**：SessionStore 使用 `LIKE` 查询，性能和准确性差。

**设计**：

```sql
-- 在 schema.ts 中添加
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
  content,
  role,
  session_id,
  content='messages',
  content_rowid='rowid',
  tokenize='unicode61'
);

-- 触发器自动同步
CREATE TRIGGER messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(rowid, content, role, session_id)
  VALUES (new.rowid, new.content, new.role, new.session_id);
END;

CREATE TRIGGER messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, content, role, session_id)
  VALUES ('delete', old.rowid, old.content, old.role, old.session_id);
END;
```

**搜索增强**：

```typescript
// src/core/session/search.ts
export interface SearchResult {
  sessionId: string;
  messageId: string;
  content: string;
  rank: number;          -- FTS5 bm25 排名
  snippet: string;       -- 高亮片段
  summary?: string;      -- LLM 生成的上下文摘要
}

export class SessionSearch {
  constructor(private db: Database) {}

  /** FTS5 全文搜索 */
  search(query: string, options?: SearchOptions): SearchResult[];

  /** 跨会话搜索，带上下文窗口 */
  searchWithContext(query: string, contextWindow?: number): SearchResult[];

  /** LLM 辅助摘要 — 对搜索结果做语义压缩 */
  async searchWithSummary(query: string): Promise<{ results: SearchResult[]; summary: string }>;
}
```

### 4.3 安全模型

**问题**：仅有 Token 认证，缺少用户配对、权限分级、沙箱隔离。

**设计**：

#### 4.3.1 用户配对系统

```typescript
// src/core/security/pairing.ts
export interface PairingRequest {
  id: string;
  platform: string;       -- 'telegram' | 'discord' | 'web' | ...
  platformUserId: string;
  displayName: string;
  status: 'pending' | 'approved' | 'rejected';
  code: string;           -- 6位配对码
  createdAt: string;
  expiresAt: string;      -- 10分钟过期
}

export class PairingManager {
  /** 创建配对请求（未知用户首次发消息时触发） */
  createRequest(platform: string, platformUserId: string): PairingRequest;

  /** 列出待审批的配对请求 */
  listPending(): PairingRequest[];

  /** 审批/拒绝配对请求 */
  resolve(requestId: string, approved: boolean): void;

  /** 检查用户是否已配对 */
  isPaired(platform: string, platformUserId: string): boolean;
}
```

**配对流程**：

```
未知用户发消息 → 检查 isPaired() → 否 → 生成 6 位配对码
→ 发给用户 "请输入配对码或联系管理员审批"
→ 管理员在 Web UI 或 CLI 中审批 → 用户被加入白名单
→ 后续消息正常处理
```

#### 4.3.2 权限模型

```typescript
// src/core/security/permissions.ts
export type Permission =
  | 'chat'           -- 基本对话
  | 'tools'          -- 使用工具
  | 'canvas'         -- 写入 Canvas
  | 'subagent'       -- 创建子 Agent
  | 'admin'          -- 管理操作（配对审批、配置修改）
  | 'cron'           -- 管理定时任务
  | 'channel.send'   -- 主动发送通道消息
  | 'memory.write'   -- 写入长期记忆
  | 'skill.create'   -- 创建/修改 Skill
  | 'browser'        -- 浏览器控制
  | 'device'         -- 设备节点访问
  | 'file'           -- 文件系统访问
  | 'shell'          -- Shell 命令执行
  ;

export interface UserPermissions {
  userId: string;
  role: 'admin' | 'user' | 'guest';
  permissions: Set<Permission>;
  restrictions: {
    maxTokensPerRequest?: number;
    maxTurnsPerSession?: number;
    allowedModels?: string[];
    rateLimit?: { requests: number; windowMs: number };
  };
}
```

#### 4.3.3 Docker 沙箱

```typescript
// src/core/security/sandbox.ts
export interface SandboxConfig {
  enabled: boolean;
  image: string;             -- Docker 镜像（默认 openhermes/sandbox）
  memoryMB: number;          -- 内存限制（默认 512）
  cpuQuota: number;          -- CPU 限制（默认 1.0）
  timeoutMs: number;         -- 执行超时（默认 30000）
  networkDisabled: boolean;  -- 禁用网络（默认 true）
  readOnlyRoot: boolean;     -- 只读根文件系统（默认 true）
  maxFileSize: number;       -- 最大文件大小（默认 10MB）
}

export class SandboxExecutor {
  /** 在 Docker 容器中执行代码 */
  async execute(code: string, language: string, config?: Partial<SandboxConfig>): Promise<SandboxResult>;

  /** 在沙箱中执行 Shell 命令 */
  async exec(command: string, config?: Partial<SandboxConfig>): Promise<SandboxResult>;

  /** 清理所有沙箱容器 */
  async cleanup(): void;
}
```

### 4.4 子 Agent 进程级隔离和终止

**问题**：子 Agent 运行在同一进程中，kill 只是标记状态，无法真正终止。

**设计**：

```typescript
// src/agent/worker-pool.ts
export interface AgentWorker {
  id: string;
  process: Worker;              -- Node.js Worker Thread
  status: 'idle' | 'running' | 'completed' | 'failed' | 'killed';
  createdAt: number;
}

export class AgentWorkerPool {
  private workers: Map<string, AgentWorker> = new Map();
  private maxWorkers: number;   -- 默认 5

  /** 在 Worker Thread 中运行 Agent */
  async spawn(config: AgentSpawnConfig): Promise<string>;

  /** 发送消息给正在运行的 Worker */
  async sendMessage(workerId: string, message: string): Promise<string>;

  /** 真正终止 Worker（terminate） */
  async kill(workerId: string): Promise<void>;

  /** 获取 Worker 状态 */
  getStatus(workerId: string): AgentWorker['status'];

  /** 获取所有 Worker */
  list(): AgentWorker[];

  /** 清理已完成的 Worker */
  cleanup(): void;
}
```

**Worker Thread 通信协议**：

```typescript
// Worker <-> 主线程消息类型
type WorkerMessage =
  | { type: 'run'; config: AgentSpawnConfig; message: string; history: ChatMessage[] }
  | { type: 'abort' }
  ;

type WorkerResponse =
  | { type: 'started'; workerId: string }
  | { type: 'stream'; content: string }
  | { type: 'tool_call'; name: string; arguments: string }
  | { type: 'tool_result'; name: string; result: string }
  | { type: 'completed'; result: AgentResult }
  | { type: 'error'; error: string }
  ;
```

**改动点**：
- `SubagentOrchestrator` 使用 `AgentWorkerPool` 替代直接创建 `AgentEngine`
- `subagent_kill` 工具调用 `workerPool.kill(id)` 真正终止
- 子 Agent 共享主线程的 `ToolRegistry` 通过结构化克隆（Worker Thread 支持）

---

## 五、Phase 5 — 通道扩展

### 5.1 通道架构重构

**问题**：当前 `ChannelMessage` 仅支持文本，`ChannelAdapter` 缺少富媒体、编辑、删除等能力。

**新接口设计**：

```typescript
// src/channels/base.ts（重构）
export interface ChannelMessage {
  id: string;
  platform: string;
  userId: string;
  chatId: string;
  content: string;
  media?: ChannelMedia;          -- 新增：富媒体
  replyTo?: string;              -- 新增：回复引用
  editedAt?: string;             -- 新增：编辑时间
  metadata: Record<string, unknown>;
}

export interface ChannelMedia {
  type: 'image' | 'audio' | 'video' | 'file' | 'sticker' | 'location' | 'contact';
  url?: string;
  data?: Buffer;
  mimeType?: string;
  fileName?: string;
  fileSize?: number;
  caption?: string;
  duration?: number;             -- 音视频时长
  latitude?: number;             -- 地理位置
  longitude?: number;
}

export interface ChannelCapabilities {
  text: boolean;
  markdown: boolean;
  html: boolean;
  image: boolean;
  audio: boolean;
  video: boolean;
  file: boolean;
  editMessage: boolean;
  deleteMessage: boolean;
  inlineKeyboard: boolean;
  reactions: boolean;
  threads: boolean;
  voiceMessages: boolean;
}

export abstract class ChannelAdapter {
  abstract get capabilities(): ChannelCapabilities;

  // 新增方法
  abstract editMessage(chatId: string, messageId: string, content: string): Promise<void>;
  abstract deleteMessage(chatId: string, messageId: string): Promise<void>;
  abstract sendMedia(chatId: string, media: ChannelMedia): Promise<string>;
  abstract sendTyping(chatId: string): Promise<void>;
}
```

### 5.2 通道工厂

```typescript
// src/channels/factory.ts
export type ChannelType =
  | 'telegram' | 'whatsapp' | 'discord' | 'slack' | 'signal'
  | 'wechat' | 'feishu' | 'teams' | 'irc' | 'matrix'
  | 'line' | 'mattermost' | 'imessage' | 'gmail' | 'twitch'
  | 'nostr' | 'synology' | 'zalo' | 'webchat' | 'webhook'
  ;

export class ChannelFactory {
  private registry: Map<ChannelType, ChannelAdapterConstructor> = new Map();

  register(type: ChannelType, constructor: ChannelAdapterConstructor): void;
  create(type: ChannelType, config: ChannelConfig): ChannelAdapter;
}

// CLI 启动时自动注册内置通道
const factory = new ChannelFactory();
factory.register('telegram', TelegramAdapter);
factory.register('whatsapp', WhatsAppAdapter);
// ... 其余通道
```

### 5.3 各通道实现清单

每个通道实现一个独立的 `src/channels/adapters/<platform>.ts` 文件，继承重构后的 `ChannelAdapter`。

| # | 通道 | 协议/SDK | 实现复杂度 | 优先级 |
|---|------|----------|-----------|--------|
| 1 | **Telegram** | grammy / Bot API (HTTP) | 已有，需升级 | P0 |
| 2 | **WhatsApp** | Baileys (WebSocket) | 高 — WebRTC 加密 | P0 |
| 3 | **Discord** | discord.js (WebSocket) | 中 | P0 |
| 4 | **Slack** | Bolt SDK (WebSocket/HTTP) | 中 | P0 |
| 5 | **WeChat** | 腾讯官方插件 / wechaty | 高 — 多协议 | P0 |
| 6 | **飞书** | 官方 SDK (HTTP) | 中 | P1 |
| 7 | **Teams** | Bot Framework SDK | 中 | P1 |
| 8 | **Signal** | signal-cli (DBus/JSON) | 高 — 需要信号客户端 | P1 |
| 9 | **iMessage** | BlueBubbles (macOS 专用) | 高 — 需要 Mac | P2 |
| 10 | **IRC** | irc-framework | 低 | P2 |
| 11 | **Matrix** | matrix-bot-sdk | 中 | P2 |
| 12 | **LINE** | @line/bot-sdk (HTTP) | 中 | P2 |
| 13 | **Mattermost** | driver (WebSocket) | 中 | P2 |
| 14 | **Gmail** | Pub/Sub + gmail API | 中 | P3 |
| 15 | **Twitch** | tmi.js (IRC) | 低 | P3 |
| 16 | **Nostr** | nostr-tools (WebSocket) | 中 | P3 |
| 17 | **Synology Chat** | HTTP API | 低 | P3 |
| 18 | **Zalo** | Zalo OA API (HTTP) | 低 | P3 |
| 19 | **WebChat** | WebSocket (已有嵌入式UI) | 已有，需升级 | P0 |
| 20 | **Webhook** | HTTP POST (已实现) | 已有 | P0 |

**各通道共同模式**：

```
1. 构造函数接收 ChannelConfig（平台特有参数如 botToken、channelId）
2. start() 中建立连接（WebSocket 长连接或 HTTP 长轮询）
3. 将平台消息转换为标准 ChannelMessage（含 ChannelMedia）
4. 调用 handler.onMessage(message) 交给 AgentEngine
5. reply() / sendMedia() 将标准格式转回平台 API 调用
6. 实现 capabilities 属性声明支持的功能
```

### 5.4 通道配置结构

```typescript
// src/config/types.ts 扩展
export interface ChannelsConfig {
  [platform: string]: {
    enabled: boolean;
    adapter: string;             -- 适配器类名或路径
    options: Record<string, unknown>;  -- 平台特有配置
    allowedUsers?: string[];
    allowedGroups?: string[];
    replyMode?: 'quote' | 'thread' | 'direct';
    maxMessageLength?: number;
    rateLimit?: { messages: number; windowMs: number };
  };
}

// openhermes.json5 示例
channels: {
  telegram: {
    enabled: true,
    adapter: "telegram",
    options: { botToken: "${TELEGRAM_BOT_TOKEN}" },
    allowedUsers: ["123456"],
    replyMode: "direct"
  },
  whatsapp: {
    enabled: true,
    adapter: "whatsapp",
    options: { sessionPath: "./whatsapp-session" },
    replyMode: "quote"
  },
  discord: {
    enabled: true,
    adapter: "discord",
    options: { botToken: "${DISCORD_BOT_TOKEN}", guildId: "..." },
    allowedChannels: ["general", "ai-chat"]
  }
}
```

---

## 六、Phase 6 — 智能中枢

### 6.1 自改进学习闭环

这是 Hermes 最核心的特性，也是 OpenHermes 需要从零构建的最大能力。

#### 6.1.1 架构设计

```
Agent 完成任务
    │
    ├─ 任务复杂度评估器（≥ 5 次工具调用 → 触发学习）
    │
    ▼
Skill 创造器（LLM 提取方法 → 生成 Skill prompt + tools）
    │
    ▼
Skill 存储器（保存到 skill_versions 表 + 文件系统）
    │
    ▼
Skill 匹配器（下次任务开始时 → 匹配已有 Skill → 自动加载）
    │
    ▼
Skill 改进器（使用后评分 → 不满足阈值 → LLM 改进 prompt → 保存新版本）
```

#### 6.1.2 核心组件

```typescript
// src/agent/learning/types.ts
export interface LearningEvent {
  sessionId: string;
  taskDescription: string;         -- 用户原始请求
  toolCalls: Array<{
    name: string;
    arguments: string;
    result: string;
    success: boolean;
  }>;
  finalResult: string;
  totalTurns: number;
  totalTokens: { input: number; output: number };
  duration: number;                -- ms
  userFeedback?: 'positive' | 'negative';  -- 可选的用户反馈
}

export interface SkillCandidate {
  name: string;                    -- 自动生成的技能名
  description: string;
  prompt: string;                  -- 提取的 system prompt
  tools: string[];                 -- 使用的工具列表
  model?: string;                  -- 推荐模型
  category: string;                -- 分类（coding/analysis/writing/research/...）
  tags: string[];
}

export interface SkillPerformance {
  skillName: string;
  version: number;
  usesCount: number;
  successRate: number;             -- 成功完成比例
  avgTurns: number;                -- 平均轮次
  avgTokens: number;               -- 平均 token 消耗
  avgDuration: number;             -- 平均耗时
  lastUsed: string;
  userSatisfaction: number;        -- 基于用户反馈的平均分
}
```

```typescript
// src/agent/learning/skill-creator.ts
export class SkillCreator {
  constructor(private adapter: ModelAdapter) {}

  /** 评估任务是否值得学习 */
  shouldLearn(event: LearningEvent): boolean;

  /** 从任务执行中提取 Skill */
  async createFromEvent(event: LearningEvent): Promise<SkillCandidate | null>;

  /** 将 Skill 候选持久化 */
  async save(candidate: SkillCandidate): Promise<string>;  -- 返回 skillId
}
```

```typescript
// src/agent/learning/skill-matcher.ts
export class SkillMatcher {
  /** 根据用户消息匹配最佳 Skill */
  async match(userMessage: string): Promise<MatchedSkill | null>;

  /** 列出所有可用的自动创建 Skill */
  listAutoSkills(): SkillPerformance[];
}
```

```typescript
// src/agent/learning/skill-improver.ts
export class SkillImprover {
  constructor(private adapter: ModelAdapter) {}

  /** 分析 Skill 的使用历史，判断是否需要改进 */
  shouldImprove(performance: SkillPerformance): boolean;

  /** 使用 LLM 改进 Skill prompt */
  async improve(skillName: string, performance: SkillPerformance): Promise<SkillCandidate | null>;

  /** A/B 测试：保留旧版本，同时创建新版本 */
  async improveWithABTest(skillName: string): Promise<string>;  -- 新版本 ID
}
```

#### 6.1.3 学习触发机制

```typescript
// 集成到 AgentEngine.run() 的结尾
private async postRunLearning(result: AgentResult, userMessage: string): Promise<void> {
  const event: LearningEvent = {
    sessionId: this.contextId,
    taskDescription: userMessage,
    toolCalls: result.toolCalls,
    finalResult: result.content,
    totalTurns: result.turns,
    totalTokens: result.usage,
    duration: result.duration,
  };

  if (this.skillCreator.shouldLearn(event)) {
    const candidate = await this.skillCreator.createFromEvent(event);
    if (candidate) {
      await this.skillCreator.save(candidate);
      // 可选：通知用户 "我从这次任务中学到了新技能"
    }
  }
}
```

#### 6.1.4 Skill 自动加载

```typescript
// 在 AgentEngine 构造时，自动匹配 Skill
private async autoSelectSkill(userMessage: string): Promise<Skill | null> {
  const matched = await this.skillMatcher.match(userMessage);
  if (matched && matched.confidence > 0.7) {
    const skill = this.skillLoader.get(matched.skillName);
    if (skill) {
      return skill;
    }
  }
  return null;
}
```

### 6.2 FTS5 搜索增强（与 Phase 4 的 FTS5 基础配合）

**LLM 辅助摘要**：

```typescript
// src/core/session/search.ts 扩展
export class SessionSearch {
  /** 语义搜索 — 用 LLM 理解查询意图后搜索 */
  async semanticSearch(query: string, topK?: number): Promise<SearchResult[]>;

  /** 会话重建 — 找到相关历史，用 LLM 生成上下文摘要 */
  async buildContext(query: string, maxTokens?: number): Promise<string>;

  /** 跨会话知识提取 — 从多个历史会话中提取相关知识点 */
  async extractKnowledge(query: string): Promise<KnowledgeEntry[]>;
}
```

---

## 七、Phase 7 — 浏览器 + 语音

### 7.1 CDP 浏览器控制

**问题**：当前 Canvas 仅支持写入静态 HTML。需要真正的浏览器自动化能力。

**设计**：

```typescript
// src/browser/manager.ts
export interface BrowserConfig {
  enabled: boolean;
  headless: boolean;              -- 默认 true
  browserPath?: string;           -- Chrome/Chromium 路径
  viewport: { width: number; height: number };
  timeout: number;                -- 默认 30000ms
  sandbox: boolean;               -- 默认 true
  maxPages: number;               -- 默认 5
}

export class BrowserManager {
  private browser: Browser;       -- CDP 连接
  private pages: Map<string, Page>;

  /** 启动浏览器实例 */
  async start(config?: Partial<BrowserConfig>): Promise<void>;

  /** 创建新页面 */
  async newPage(url?: string): Promise<string>;  -- 返回 pageId

  /** 导航到 URL */
  async navigate(pageId: string, url: string): Promise<PageInfo>;

  /** 截图 */
  async screenshot(pageId: string, options?: ScreenshotOptions): Promise<Buffer>;

  /** 执行 JavaScript */
  async evaluate(pageId: string, expression: string): Promise<unknown>;

  /** 点击元素 */
  async click(pageId: string, selector: string): Promise<void>;

  /** 输入文本 */
  async type(pageId: string, selector: string, text: string): Promise<void>;

  /** 获取页面内容 */
  async getContent(pageId: string): Promise<string>;

  /** 关闭页面 */
  async closePage(pageId: string): Promise<void>;

  /** 关闭浏览器 */
  async stop(): Promise<void>;
}
```

**Agent 工具**：

```typescript
// src/browser/tools/
// browser_navigate — 打开网页
// browser_click — 点击元素
// browser_type — 输入文本
// browser_screenshot — 截图并写入 Canvas
// browser_execute — 执行 JavaScript
// browser_read — 读取页面文本内容
// browser_close — 关闭页面
```

每个工具桥接 `BrowserManager` 的方法到 `ToolHandler` 接口。截图结果通过 `CanvasHost.write()` 生成可访问的 URL。

**安全限制**：
- 仅允许 HTTP/HTTPS 协议
- 禁止访问 localhost/127.0.0.1（防止 SSRF）
- 每页执行超时
- 总页面数限制

### 7.2 语音交互

#### 7.2.1 语音输入（STT）

```typescript
// src/voice/stt.ts
export interface STTConfig {
  provider: 'whisper' | 'azure' | 'deepgram' | 'local';
  language?: string;              -- 默认自动检测
  model?: string;                 -- whisper: base/turbo/large
  apiKey?: string;
  endpoint?: string;
}

export class SpeechToText {
  constructor(private config: STTConfig) {}

  /** 音频转文本 */
  async transcribe(audio: Buffer, format?: string): Promise<STTResult>;
}

export interface STTResult {
  text: string;
  language: string;
  confidence: number;
  segments?: Array<{
    text: string;
    start: number;
    end: number;
  }>;
}
```

#### 7.2.2 语音输出（TTS）

```typescript
// src/voice/tts.ts
export interface TTSConfig {
  provider: 'elevenlabs' | 'azure' | 'system' | 'local';
  voice?: string;
  apiKey?: string;
  endpoint?: string;
  speed?: number;                 -- 语速倍率
  format?: 'mp3' | 'wav' | 'opus';
}

export class TextToSpeech {
  constructor(private config: TTSConfig) {}

  /** 文本转语音 */
  async synthesize(text: string): Promise<Buffer>;
}
```

#### 7.2.3 语音唤醒

```typescript
// src/voice/wake.ts
export interface WakeWordConfig {
  enabled: boolean;
  keyword: string;                -- 唤醒词，默认 "hey hermes"
  sensitivity: number;            -- 0.0 - 1.0，默认 0.5
  language: string;               -- 默认 "en"
}

export class WakeWordDetector {
  /** 开始监听麦克风（Node.js 上需要 native addon） */
  async start(onWake: () => void): Promise<void>;
  async stop(): Promise<void>;
}
```

#### 7.2.4 连续语音模式

```typescript
// src/voice/conversation.ts
export class VoiceConversation {
  private stt: SpeechToText;
  private tts: TextToSpeech;
  private engine: AgentEngine;

  /** 启动连续对话 */
  async start(): Promise<void>;

  /** 停止对话 */
  async stop(): Promise<void>;

  /** 单次对话循环：录音 → STT → Agent → TTS → 播放 */
  private async conversationLoop(): Promise<void>;
}
```

**平台支持**：
- **macOS/iOS**：通过设备节点原生 API
- **Android**：通过设备节点原生 API
- **Web**：通过 Web Audio API + MediaRecorder
- **CLI**：通过 SoX / arecord 录音 + 系统播放器

---

## 八、Phase 8 — 部署体系

### 8.1 终端后端

**设计目标**：Agent 代码不感知运行环境，通过统一的 `RuntimeBackend` 接口抽象。

```typescript
// src/runtime/types.ts
export interface RuntimeBackend {
  type: string;
  /** 在后端中执行命令 */
  exec(command: string, options?: ExecOptions): Promise<ExecResult>;
  /** 在后端中运行 Agent */
  runAgent(config: AgentSpawnConfig): Promise<AgentResult>;
  /** 检查后端状态 */
  healthCheck(): Promise<boolean>;
  /** 获取后端信息 */
  info(): RuntimeInfo;
}

export interface RuntimeInfo {
  type: string;
  os?: string;
  arch?: string;
  memory?: number;
  cpu?: number;
  cost?: { perHour?: number; perExecution?: number };
}
```

#### 8.1.1 本地后端

```typescript
// src/runtime/backends/local.ts
export class LocalBackend implements RuntimeBackend {
  type = 'local';
  // 直接在当前进程中运行 AgentEngine
  // 默认后端，零配置
}
```

#### 8.1.2 Docker 后端

```typescript
// src/runtime/backends/docker.ts
export class DockerBackend implements RuntimeBackend {
  type = 'docker';
  private containerId?: string;

  constructor(private config: {
    image: string;                -- 默认 'openhermes/agent'
    network?: string;
    volumes?: Record<string, string>;
    env?: Record<string, string>;
    memory?: string;
    cpuQuota?: number;
  }) {}

  async start(): Promise<void>;   -- docker create + start
  async exec(command: string): Promise<ExecResult>;
  async runAgent(config: AgentSpawnConfig): Promise<AgentResult>;
  async stop(): Promise<void>;    -- docker stop + rm
}
```

#### 8.1.3 SSH 后端

```typescript
// src/runtime/backends/ssh.ts
export class SSHBackend implements RuntimeBackend {
  type = 'ssh';

  constructor(private config: {
    host: string;
    port?: number;
    username: string;
    privateKey?: string;
    password?: string;
    agentPath?: string;           -- 远程 openhermes 安装路径
  }) {}

  async exec(command: string): Promise<ExecResult>;  -- ssh2 库
  async runAgent(config: AgentSpawnConfig): Promise<AgentResult>;  -- 通过 SSH 启动远程 Agent
}
```

#### 8.1.4 Daytona 后端

```typescript
// src/runtime/backends/daytona.ts
export class DaytonaBackend implements RuntimeBackend {
  type = 'daytona';

  constructor(private config: {
    apiKey: string;
    endpoint: string;
    template?: string;            -- Daytona 镜像模板
    autoSleep?: boolean;          -- 空闲休眠
    timeoutMs?: number;
  }) {}

  /** 创建/唤醒 Daytona 工作空间 */
  async ensureWorkspace(): Promise<string>;

  async exec(command: string): Promise<ExecResult>;
  async runAgent(config: AgentSpawnConfig): Promise<AgentResult>;
}
```

#### 8.1.5 Modal 后端

```typescript
// src/runtime/backends/modal.ts
export class ModalBackend implements RuntimeBackend {
  type = 'modal';

  constructor(private config: {
    apiKey: string;
    app?: string;                 -- Modal App 名称
    image?: string;               -- 容器镜像
    gpu?: string;                 -- GPU 类型（可选）
    timeout?: number;
  }) {}

  /** 部署 Agent 函数到 Modal */
  async deploy(): Promise<string>;  -- 返回 Modal App URL

  async exec(command: string): Promise<ExecResult>;
  async runAgent(config: AgentSpawnConfig): Promise<AgentResult>;  -- 通过 Modal RPC 调用
}
```

#### 8.1.6 Singularity 后端

```typescript
// src/runtime/backends/singularity.ts
export class SingularityBackend implements RuntimeBackend {
  type = 'singularity';

  constructor(private config: {
    image: string;                -- SIF 镜像路径
    bind?: string[];              -- 绑定路径
    workdir?: string;
  }) {}

  async exec(command: string): Promise<ExecResult>;  -- singularity exec
  async runAgent(config: AgentSpawnConfig): Promise<AgentResult>;
}
```

### 8.2 Runtime 管理器

```typescript
// src/runtime/manager.ts
export class RuntimeManager {
  private backends: Map<string, RuntimeBackend> = new Map();
  private defaultBackend: string;

  /** 注册后端 */
  register(name: string, backend: RuntimeBackend): void;

  /** 获取后端 */
  get(name?: string): RuntimeBackend;

  /** 在指定后端执行 Agent */
  async runAgent(config: AgentSpawnConfig, backend?: string): Promise<AgentResult>;

  /** 检查所有后端健康状态 */
  async healthCheckAll(): Promise<Record<string, boolean>>;
}
```

### 8.3 配置集成

```json5
// openhermes.json5
{
  runtime: {
    default: "local",             -- 默认后端
    backends: {
      local: { type: "local" },
      docker: {
        type: "docker",
        image: "openhermes/agent:latest",
        memory: "512m"
      },
      ssh: {
        type: "ssh",
        host: "192.168.1.100",
        username: "hermes",
        privateKey: "${SSH_KEY_PATH}"
      },
      daytona: {
        type: "daytona",
        apiKey: "${DAYTONA_API_KEY}",
        endpoint: "https://api.daytona.io"
      },
      modal: {
        type: "modal",
        apiKey: "${MODAL_API_KEY}"
      }
    }
  }
}
```

### 8.4 Web UI — 完整 Control UI

**设计**：基于 React + Vite 的单页应用，替代嵌入式 HTML。

```
web/
  src/
    App.tsx                       -- 路由 + 布局
    components/
      Sidebar.tsx                 -- 导航
      ChatView.tsx                -- 对话界面
      MessageBubble.tsx           -- 消息气泡
      ToolCallCard.tsx            -- 工具调用展示
      SkillPicker.tsx             -- 技能选择
      CanvasViewer.tsx            -- Canvas 内容预览
      BrowserPreview.tsx          -- 浏览器控制预览
      SubagentPanel.tsx           -- 子 Agent 监控
      ChannelStatus.tsx           -- 通道连接状态
      CronManager.tsx             -- 定时任务管理
      SettingsPage.tsx            -- 配置管理
      PairingManager.tsx          -- 用户配对审批
      BudgetDashboard.tsx         -- 预算和成本看板
      AuditLog.tsx                -- 审计日志
      MemoryExplorer.tsx          -- 记忆浏览和编辑
      SkillManager.tsx            -- 技能管理（查看自动创建的 Skill）
      NodeManager.tsx             -- 设备节点管理
    hooks/
      useWebSocket.ts             -- WebSocket 实时通信
      useApi.ts                   -- REST API 封装
    pages/
      Chat.tsx                    -- 对话页
      Dashboard.tsx               -- 仪表盘
      Settings.tsx                -- 设置页
      Channels.tsx                -- 通道管理
      Skills.tsx                  -- 技能管理
      Logs.tsx                    -- 日志查看
```

**关键页面功能**：

1. **仪表盘**：系统状态、通道连接、预算使用、最近活动
2. **对话页**：多会话管理、流式响应、工具调用展示、Canvas 预览
3. **通道管理**：各通道连接状态、配对请求审批、速率限制配置
4. **技能管理**：查看手动/自动创建的 Skill、版本历史、性能指标、A/B 测试结果
5. **设置页**：模型配置、运行时后端、安全策略、Cron 任务管理
6. **日志查看**：审计日志、预算消耗、子 Agent 活动

---

## 九、Phase 9 — 设备节点

### 9.1 节点架构

```
┌──────────────────┐     WebSocket      ┌──────────────────┐
│   OpenHermes     │◄──────────────────►│   Device Node    │
│   Gateway        │     (TLS)          │   (macOS/iOS/    │
│   (主服务器)     │                    │    Android)      │
└──────────────────┘                    └──────────────────┘
      │                                         │
      │ 注册节点能力                              │ 暴露设备能力：
      │                                         │
      ├─ 摄像头拍照/录制                            ├─ Camera API
      ├─ 屏幕录制/截图                              ├─ Screen Capture
      ├─ 地理位置                                  ├─ GPS/Location
      ├─ 推送通知                                  ├─ Push Notifications
      ├─ 联系人访问                                ├─ Contacts
      ├─ 日历读写                                  ├─ Calendar
      ├─ 短信/电话（Android）                        ├─ SMS/Phone
      ├─ 文件系统                                  ├─ File System
      ├─ 剪贴板                                    ├─ Clipboard
      ├─ 语音输入/输出                              ├─ Audio I/O
      └─ 生物识别                                  └─ Biometrics
```

### 9.2 节点通信协议

```typescript
// src/nodes/protocol.ts
export interface NodeMessage {
  id: string;
  type: 'register' | 'capability_query' | 'capability_invoke' | 'event' | 'heartbeat' | 'config';
  nodeId: string;
  payload: unknown;
  timestamp: string;
}

// 节点注册
export interface NodeRegistration {
  nodeId: string;
  platform: 'macos' | 'ios' | 'android' | 'linux' | 'windows';
  capabilities: NodeCapability[];
  deviceInfo: {
    model: string;
    osVersion: string;
    screenResolution: { width: number; height: number };
    batteryLevel?: number;
    isCharging?: boolean;
  };
}

export type NodeCapability =
  | { type: 'camera'; modes: ('photo' | 'video')[] }
  | { type: 'screen_capture' }
  | { type: 'location' }
  | { type: 'notifications' }
  | { type: 'contacts' }
  | { type: 'calendar' }
  | { type: 'sms'; permissions: ('read' | 'send')[] }
  | { type: 'phone' }
  | { type: 'files'; access: ('read' | 'write')[] }
  | { type: 'clipboard' }
  | { type: 'audio'; modes: ('record' | 'playback')[] }
  | { type: 'biometrics' }
  ;
```

### 9.3 节点管理器

```typescript
// src/nodes/manager.ts
export class NodeManager {
  private nodes: Map<string, ConnectedNode> = new Map();

  /** 处理节点 WebSocket 连接 */
  handleConnection(ws: WebSocket): void;

  /** 获取所有已注册节点 */
  listNodes(): NodeRegistration[];

  /** 调用节点能力 */
  async invoke(nodeId: string, capability: string, params: unknown): Promise<unknown>;

  /** 向节点推送配置 */
  async pushConfig(nodeId: string, config: unknown): Promise<void>;

  /** 检查节点是否在线 */
  isOnline(nodeId: string): boolean;

  /** 移除节点注册 */
  unregister(nodeId: string): void;
}
```

### 9.4 Agent 节点工具

```typescript
// src/nodes/tools/
// node_list       — 列出可用设备节点
// node_camera     — 拍照/录制
// node_screen     — 屏幕截图
// node_location   — 获取地理位置
// node_notify     — 发送推送通知
// node_contacts   — 查询联系人
// node_calendar   — 读写日历
// node_sms        — 发送短信（Android）
// node_file       — 文件操作
// node_clipboard  — 剪贴板操作
// node_audio      — 录音/播放
```

### 9.5 原生客户端

#### 9.5.1 macOS 菜单栏应用

```
技术栈：Swift + SwiftUI
功能：
- 菜单栏常驻图标
- WebSocket 连接到 Gateway
- 摄像头拍照/录制
- 屏幕截图/录制
- 系统通知
- 剪贴板读写
- 文件系统访问
- 语音输入（系统 Speech 框架）
```

#### 9.5.2 iOS 应用

```
技术栈：Swift + SwiftUI
功能：
- WebSocket 连接到 Gateway
- 摄像头（AVFoundation）
- 相册访问
- 地理位置（Core Location）
- 推送通知（APNs）
- 语音输入/输出（Speech 框架 + AVFoundation）
- 剪贴板
- Safari 自动化（SFSafariViewController）
- 快捷指令集成
```

#### 9.5.3 Android 应用

```
技术栈：Kotlin + Jetpack Compose
功能：
- WebSocket 连接到 Gateway
- 摄像头（CameraX）
- 地理位置（FusedLocationProvider）
- 推送通知（FCM）
- 短信/电话（需权限）
- 联系人（Contacts Provider）
- 日历（Calendar Provider）
- 文件系统（SAF）
- 语音输入/输出（SpeechRecognizer + TTS）
- 通知监听（NotificationListenerService）
- 快速设置磁贴
```

### 9.6 Node SDK

为非移动设备提供 Node.js SDK，任何能运行 Node 的设备都可以成为节点。

```typescript
// npm包: @openhermes/node-sdk
import { OpenHermesNode } from '@openhermes/node-sdk';

const node = new OpenHermesNode({
  gateway: 'ws://192.168.1.10:8787',
  token: 'my-secret',
  capabilities: ['camera', 'location', 'files'],
});

node.on('camera.photo', async (params) => {
  // 自定义拍照逻辑
  const photo = await takePhoto();
  return photo;
});

node.on('location', async () => {
  return { lat: 39.9, lng: 116.4 };
});

await node.connect();
```

---

## 十、整体架构图

```
                        ┌─────────────────────────────────────────────┐
                        │              OpenHermes Gateway              │
                        │                                              │
  20+ 消息通道 ────────►│  ChannelRegistry ──► AgentEngine ──► LLM   │
  (Telegram/WhatsApp/   │       │                                    │
   Discord/Slack/...)   │       ├── ToolRegistry                     │
                        │       │   ├── MCP Tools                    │
  设备节点 ─────────────►│  NodeManager         │   ├── Browser Tools    │
  (macOS/iOS/Android)   │       │   ├── Node Tools                     │
                        │       │   ├── Canvas Tools                   │
  Web UI ──────────────►│  WebSocketServer     │   ├── Todo Tools      │
  (React SPA)           │       │   ├── Learning Tools                 │
                        │       │   └── Extension Tools                │
  CLI ─────────────────►│       │                                        │
                        │  GatewayServer ──► SubagentOrchestrator      │
                        │       │           │                           │
                        │  CronService       │── Worker Thread Pool     │
                        │       │           │                           │
                        │  McpManager         └── RuntimeBackend        │
                        │       │                   ├── Local           │
                        │  SkillLoader             ├── Docker           │
                        │  ExtensionLoader         ├── SSH              │
                        │  PluginRegistry          ├── Daytona          │
                        │                          ├── Modal            │
                        │  Security                └── Singularity      │
                        │   ├── PairingManager                          │
                        │   ├── PermissionManager                       │
                        │   └── SandboxExecutor                         │
                        │                                                │
                        │  Persistence (SQLite)                         │
                        │   ├── SessionStore + FTS5                     │
                        │   ├── BudgetStore                             │
                        │   ├── AuditStore                              │
                        │   ├── MemoryStore                             │
                        │   ├── TodoStore                               │
                        │   └── SkillVersionStore                       │
                        │                                                │
                        │  Learning                                      │
                        │   ├── SkillCreator                             │
                        │   ├── SkillMatcher                             │
                        │   └── SkillImprover                            │
                        │                                                │
                        │  Voice                                         │
                        │   ├── SpeechToText                             │
                        │   ├── TextToSpeech                             │
                        │   ├── WakeWordDetector                         │
                        │   └── VoiceConversation                        │
                        └────────────────────────────────────────────────┘
```

---

## 十一、配置结构全量设计

```typescript
// src/config/types.ts 最终版
export interface AppConfig {
  gateway: GatewayConfig;
  models: ModelsConfig;
  agent: AgentModelConfig;
  session: SessionConfig;
  memory: MemoryConfig;
  logLevel: string;

  // Phase 4 新增
  security: SecurityConfig;
  sandbox: SandboxConfig;

  // Phase 5 新增
  channels: ChannelsConfig;

  // Phase 6 新增
  learning: LearningConfig;

  // Phase 7 新增
  browser: BrowserConfig;
  voice: VoiceConfig;

  // Phase 8 新增
  runtime: RuntimeConfig;
  web: WebConfig;

  // Phase 9 新增
  nodes: NodesConfig;

  // 已有
  mcp?: McpConfig;
  cron?: CronConfig;
  extensionsDir?: string;
  skillsDir?: string;
}
```

---

## 十二、新增文件结构

```
src/
  core/
    persistence/
      database.ts                  -- 统一数据库管理器
      budget-store.ts              -- 预算 SQLite 持久化
      audit-store.ts               -- 审计 SQLite 持久化
      memory-store.ts              -- 记忆 SQLite 持久化
      migration.ts                 -- 数据库版本迁移
    session/
      search.ts                    -- FTS5 搜索 + LLM 摘要
    security/
      pairing.ts                   -- 用户配对管理
      permissions.ts               -- 权限管理
      sandbox.ts                   -- Docker 沙箱执行
  channels/
    base.ts                        -- 重构：富媒体 + 能力声明
    factory.ts                     -- 通道工厂
    adapters/
      telegram.ts                  -- 已有，升级
      whatsapp.ts                  -- 新增
      discord.ts                   -- 新增
      slack.ts                     -- 新增
      wechat.ts                    -- 新增
      feishu.ts                    -- 新增
      teams.ts                     -- 新增
      signal.ts                    -- 新增
      imessage.ts                  -- 新增
      irc.ts                       -- 新增
      matrix.ts                    -- 新增
      line.ts                      -- 新增
      mattermost.ts                -- 新增
      gmail.ts                     -- 新增
      twitch.ts                    -- 新增
      nostr.ts                     -- 新增
      synology.ts                  -- 新增
      zalo.ts                      -- 新增
      webchat.ts                   -- 新增（替代嵌入式 HTML）
      webhook.ts                   -- 已有，升级
  agent/
    learning/
      types.ts                     -- 学习系统类型
      skill-creator.ts             -- Skill 自动创建
      skill-matcher.ts             -- Skill 自动匹配
      skill-improver.ts            -- Skill 自动改进
    worker-pool.ts                 -- Worker Thread 池
  browser/
    manager.ts                     -- CDP 浏览器管理
    tools/
      browser-navigate.ts
      browser-click.ts
      browser-type.ts
      browser-screenshot.ts
      browser-execute.ts
      browser-read.ts
      browser-close.ts
  voice/
    stt.ts                         -- 语音转文本
    tts.ts                         -- 文本转语音
    wake.ts                        -- 唤醒词检测
    conversation.ts                -- 连续对话
  runtime/
    types.ts                       -- RuntimeBackend 接口
    manager.ts                     -- Runtime 管理器
    backends/
      local.ts
      docker.ts
      ssh.ts
      daytona.ts
      modal.ts
      singularity.ts
  nodes/
    protocol.ts                    -- 节点通信协议
    manager.ts                     -- 节点管理器
    tools/
      node-list.ts
      node-camera.ts
      node-screen.ts
      node-location.ts
      node-notify.ts
      node-contacts.ts
      node-calendar.ts
      node-sms.ts
      node-file.ts
      node-clipboard.ts
      node-audio.ts
  web/                             -- React SPA（已有骨架）
    src/
      App.tsx
      components/                  -- 见 8.4 节
      hooks/
      pages/
  clients/
    macos/                         -- Swift SwiftUI 菜单栏应用
    ios/                           -- Swift SwiftUI iOS 应用
    android/                       -- Kotlin Compose Android 应用
    node-sdk/                      -- @openhermes/node-sdk npm 包
```

---

## 十三、实施优先级和预估规模

| Phase | 能力 | 新增文件数 | 核心改动 | 预估代码量 |
|-------|------|-----------|---------|-----------|
| 4 | 持久化 + 搜索 + 安全 + 子Agent | ~15 | database.ts, FTS5, pairing, sandbox, worker-pool | ~3000 行 |
| 5 | 20+ 通道 | ~25 | base.ts 重构, factory, 16 个新适配器 | ~5000 行 |
| 6 | 自学习 + 搜索增强 | ~8 | learning/*, search.ts 扩展 | ~2000 行 |
| 7 | 浏览器 + 语音 | ~15 | browser/*, voice/* | ~3000 行 |
| 8 | 6 种后端 + Web UI | ~30 | runtime/*, web/src/* | ~6000 行 |
| 9 | 设备节点 | ~20 | nodes/*, clients/* (3个原生项目) | ~5000 行 (TS) + 原生代码 |
| **合计** | | **~113 个新文件** | | **~24000 行 TS + 原生代码** |

---

## 十四、依赖关系

```
Phase 4 (基础加固)
  │
  ├── Phase 5 (通道扩展) ─── 可与 Phase 6 并行
  │
  ├── Phase 6 (智能中枢) ─── 可与 Phase 5 并行
  │
  ├── Phase 7 (浏览器+语音) ─── 依赖 Phase 4 的 SandboxExecutor
  │
  ├── Phase 8 (部署+Web UI) ─── 依赖 Phase 4 的持久化
  │
  └── Phase 9 (设备节点) ─── 依赖 Phase 4 的安全模型 + Phase 8 的 WebSocket Server
```

**可并行的组合**：
- Phase 5 + Phase 6 可以同时开发
- Phase 7 + Phase 8 的 Web UI 部分可以并行
- Phase 9 的 Node SDK 和原生客户端可以分别独立开发

---

## 十五、风险和挑战

| 风险 | 影响 | 缓解措施 |
|------|------|---------|
| WhatsApp 加密协议逆向工程复杂 | 通道稳定性 | 使用 Baileys 开源库，跟随社区更新 |
| 原生客户端（3 个平台）开发量大 | 时间线 | Phase 9 放在最后，先用 Node SDK 验证 |
| CDP 浏览器控制需要 Chrome 安装 | 部署复杂度 | 提供内置 Chromium 下载脚本 |
| Docker/Modal/Daytona 后端测试困难 | CI/CD | 使用 mock 测试 + 可选集成测试 |
| FTS5 在 sql.js (WASM) 中性能 | 搜索体验 | 大数据量时考虑迁移到 better-sqlite3 |
| 自学习 LLM 调用额外 token 消耗 | 成本 | 仅在复杂任务后触发，可配置关闭 |
| 20+ 通道各自 API 变更频繁 | 维护成本 | 统一适配器模式 + 社区贡献 |
| 语音唤醒需要 native addon | 跨平台兼容 | 用 porcupine 开源方案 + Web Speech API 回退 |
