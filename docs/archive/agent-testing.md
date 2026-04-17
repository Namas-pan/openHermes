# Agent 模块测试设计

> 对应 `src/agent/`。目标：将 agent 执行层从 0 测试提升到 ≥ 80% 行覆盖，全部用例离线运行（不发起真实 HTTP）。

## 1. 文件布局

```
tests/agent/
├── tool-registry.test.ts
├── engine.test.ts
├── fixtures/
│   ├── mock-adapter.ts          # 可编排响应序列的 Mock ModelAdapter
│   └── fetch-mock.ts            # fetch stub 辅助
└── adapters/
    ├── openai.test.ts
    └── anthropic.test.ts
```

## 2. ToolRegistry 用例（`tool-registry.test.ts`）

| # | 用例 | 断言 |
|---|---|---|
| 1 | 注册新工具后 `size === 1` | ✓ |
| 2 | `get(name)` 返回对应 handler，未知名返回 undefined | ✓ |
| 3 | `listNames()` 顺序与注册顺序一致 | ✓ |
| 4 | `getDefinitions()` 只包含 definition，不泄露 execute | ✓ |
| 5 | 同名重复注册：后者覆盖前者 | ✓ |
| 6 | `unregister` 存在返回 true，不存在返回 false | ✓ |
| 7 | `execute` 未知工具 → JSON 含 `error: "Unknown tool: X"` | ✓ |
| 8 | `execute` 正常返回 handler 结果原样透传 | ✓ |
| 9 | `execute` 工具抛 Error → 捕获为 `{error: msg}` JSON | ✓ |
| 10 | `execute` 工具抛非 Error（如 string）→ 捕获为字符串 | ✓ |

## 3. AgentEngine 用例（`engine.test.ts`）

使用 `MockAdapter`，由测试预编排响应队列：`adapter.queue([resp1, resp2, ...])`。

| # | 场景 | 关键断言 |
|---|---|---|
| 1 | 单轮无工具 | `turns===1`, `finished===true`, `content` 透传 |
| 2 | 一次工具调用后结束 | `turns===2`, `toolCalls.length===1`, messages 含 tool 角色 |
| 3 | 单轮内多个并行工具 | 每个工具都被执行，顺序一致 |
| 4 | `maxTurns=2` 强制终止 | `finished===false`, `stopReason==="max_turns"` |
| 5 | 工具 arguments 不是合法 JSON | 降级为 `{raw: original}` 并正常执行 |
| 6 | 工具返回超过 10000 字符 | `toolCallLog[i].result.length===10000` |
| 7 | Adapter 抛可重试错误 | `stopReason` 以 `error:` 开头，循环终止（当前行为） |
| 8 | Adapter 抛不可重试错误 | 同上，`stopReason` 分类名匹配 |
| 9 | `onStream` 提供时：content chunk 透传给回调 | 回调收到完整拼接串 |
| 10 | 传入 `conversationHistory` 作为前置历史 | 请求 messages 中包含历史项 |
| 11 | 多轮 token 累加 | `usage.inputTokens` 等于各轮之和 |
| 12 | `estimateTokens` 对 system / content / toolCalls.arguments 求和，且每条消息 +4 | 数值精确 |

### 3.1 MockAdapter 约定

```ts
interface MockResponse {
  content: string | null;
  toolCalls?: ToolCall[];
  finishReason?: string;
  inputTokens?: number; outputTokens?: number;
  throwRetryable?: boolean; throwFatal?: boolean;
}
class MockAdapter implements ModelAdapter {
  readonly provider = "mock";
  queue(responses: MockResponse[]): void;
  chat(req): Promise<ChatResponse>;       // shift queue
  chatStream(req, onChunk): Promise<ChatResponse>;  // 逐字符触发 content chunk
  supportsModel(): boolean { return true; }
}
```

## 4. OpenAIAdapter 用例（`adapters/openai.test.ts`）

用 `vi.stubGlobal("fetch", vi.fn())`，不触发真实网络。

| # | 用例 | 断言 |
|---|---|---|
| 1 | `supportsModel` 对 `gpt-4o` / `o3-mini` / `chatgpt-xx` 为 true；对 `claude-x` 为 false | ✓ |
| 2 | `chat()` 发送的 body 含 `model / messages / max_tokens`；有 `systemPrompt` 时首条 system 消息注入 | ✓ |
| 3 | body 把 `toolCalls` 映射为 `tool_calls:[{type:"function",function:{...}}]` | ✓ |
| 4 | 响应 200 正常解析 content / tool_calls / usage | ✓ |
| 5 | `prompt_tokens_details.cached_tokens` 映射到 `cacheReadTokens` | ✓ |
| 6 | 非 2xx 抛 `OpenAI API error 4xx: body` | ✓ |
| 7 | `chatStream` 解析 SSE：content 增量拼接、`[DONE]` 触发 done chunk | ✓ |
| 8 | 流式 tool_calls 分片：index 相同则合并 arguments | ✓ |

## 5. AnthropicAdapter 用例（`adapters/anthropic.test.ts`）

与 OpenAI 同样方法，根据 Anthropic Messages API 字段（`input_tokens/output_tokens/cache_*`、`content: [{type:"text"|"tool_use"}]`、`x-api-key` 请求头、`anthropic-version`）断言。

| # | 用例 | 断言 |
|---|---|---|
| 1 | `supportsModel("claude-*")` 为 true，对 `gpt-*` 为 false | ✓ |
| 2 | 请求头含 `x-api-key`、`anthropic-version` | ✓ |
| 3 | `systemPrompt` 映射到顶层 `system` 字段 | ✓ |
| 4 | 工具定义映射到 `tools:[{name,description,input_schema}]` | ✓ |
| 5 | 响应 `content[]` 中 `text` 块拼到 `content`、`tool_use` 块映射为 ToolCall | ✓ |
| 6 | `usage.cache_read_input_tokens / cache_creation_input_tokens` 映射到 cache 字段 | ✓ |
| 7 | 流式事件 `content_block_delta` → content chunk；`input_json_delta` → tool_call 合并 | ✓ |
| 8 | 非 2xx 抛错并带 body | ✓ |

> Anthropic adapter 具体字段最终以 `src/agent/adapters/anthropic.ts` 当前实现为准，在写测试时以实现对齐，避免臆测字段。

## 6. 运行与验收

- `pnpm test` 全绿（原 184 + 新增 ~45，预计 ≥ 225 用例）
- 不新增运行时依赖
- 不修改 `src/agent/*` 源码（重试增强走单独文档）

## 7. 留待重试文档处理的场景

当前代码 retryable 与非 retryable 路径一致（都 break），其对应"真正的重试语义"留给 `docs/agent-retry-design.md`；本轮测试只断言**当前行为**，避免写入未来会被推翻的断言。
