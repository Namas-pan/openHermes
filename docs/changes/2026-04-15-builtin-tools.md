# 变更文档：内置 Shell / File / Web 工具

- 日期：2026-04-15
- 目标：给 Agent 注入基础操作能力，让 AI 不只是聊天，能执行命令、读写文件、抓网页

---

## 1. 新增工具清单

| 工具名 | 功能 | 安全 |
|---|---|---|
| `shell` | 执行 shell 命令，返回 stdout/stderr/exit code | 超时 30s，cwd 限制在项目目录 |
| `file_read` | 读取文件内容（文本） | 限制路径，拒绝 `.env`/`credentials` 等 |
| `file_write` | 写入/创建文件 | 同上路径限制 |
| `list_dir` | 列目录内容 | 同上路径限制 |
| `web_fetch` | HTTP GET 抓取网页内容 | 只读，超时 15s，返回前 5000 字符 |

## 2. 文件结构

每个工具一个文件，统一放在 `src/agent/tools/` 下：

```
src/agent/tools/
  shell-tool.ts
  file-read-tool.ts
  file-write-tool.ts
  list-dir-tool.ts
  web-fetch-tool.ts
```

每个文件导出一个 `createXxxTool(): ToolHandler` 工厂函数，模式与 `spawn-tool.ts` 一致。

## 3. 注册方式

在 `src/gateway/server.ts` 的 `buildRequestTools()` 里：

```ts
import { createShellTool } from "../agent/tools/shell-tool.js";
import { createFileReadTool } from "../agent/tools/file-read-tool.js";
import { createFileWriteTool } from "../agent/tools/file-write-tool.js";
import { createListDirTool } from "../agent/tools/list-dir-tool.js";
import { createWebFetchTool } from "../agent/tools/web-fetch-tool.js";

// 在 buildRequestTools() 的 return 前添加：
reg.register(createShellTool());
reg.register(createFileReadTool());
reg.register(createFileWriteTool());
reg.register(createListDirTool());
reg.register(createWebFetchTool());
```

## 4. 各工具详细设计

### 4.1 shell-tool

```ts
definition: {
  name: "shell",
  description: "在本地执行 shell 命令并返回输出。支持 ls、cat、grep、python 等标准命令。",
  parameters: {
    type: "object",
    properties: {
      command: { type: "string", description: "要执行的 shell 命令" },
      cwd: { type: "string", description: "可选，工作目录，默认为项目根目录" },
    },
    required: ["command"],
  },
}
```

- 实现：`child_process.exec(command, { cwd, timeout: 30000, maxBuffer: 1MB })`
- 返回 JSON：`{ stdout, stderr, exitCode }`
- cwd 默认 `process.cwd()`

### 4.2 file-read-tool

```ts
definition: {
  name: "file_read",
  description: "读取指定文件的内容（文本文件）。不支持读取目录。",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "文件的绝对或相对路径" },
      offset: { type: "number", description: "可选，起始行号（从 0 开始）" },
      limit: { type: "number", description: "可选，最大读取行数，默认 500" },
    },
    required: ["path"],
  },
}
```

- 实现：`fs.readFile` + 按行切割 offset/limit
- 文件大小上限 2MB，超出截断并提示
- 路径安全：`resolve(cwd, path)` 后确保在 cwd 内（防路径穿越）

### 4.3 file-write-tool

```ts
definition: {
  name: "file_write",
  description: "将内容写入文件。如果文件存在则覆盖，不存在则创建（含中间目录）。",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "文件路径" },
      content: { type: "string", description: "要写入的内容" },
    },
    required: ["path", "content"],
  },
}
```

- 实现：`fs.mkdirSync(dir, { recursive: true })` + `fs.writeFileSync`
- 同样的路径安全检查
- 拒绝写入 `.env`、`credentials`、`*key*`、`*token*` 等敏感文件名

### 4.4 list-dir-tool

```ts
definition: {
  name: "list_dir",
  description: "列出指定目录下的文件和子目录。",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "目录路径，默认为项目根目录" },
    },
    required: [],
  },
}
```

- 实现：`fs.readdir(path, { withFileTypes: true })`
- 返回 JSON 数组：`[{ name, type: "file"|"dir", size }]`
- 同样的路径安全检查

### 4.5 web-fetch-tool

```ts
definition: {
  name: "web_fetch",
  description: "抓取指定 URL 的网页内容（HTML/文本），返回正文。",
  parameters: {
    type: "object",
    properties: {
      url: { type: "string", description: "要抓取的 URL" },
    },
    required: ["url"],
  },
}
```

- 实现：Node.js 原生 `fetch()` + 提取 text
- 超时 15s
- 返回前 5000 字符（避免 token 爆炸）
- 只允许 `http://` / `https://`

## 5. 安全边界

- 所有文件操作基于 `process.cwd()` 做 `resolve` 后检查路径是否在 cwd 内，防止 `../../etc/passwd` 穿越
- 拒绝读写敏感文件（正则匹配：`/(\.env|credentials|secret|private.?key)/i`）
- shell 命令无命令白名单（信任 AI 判断 + cwd 限制），超时自动 kill
- web_fetch 只允许 HTTP/HTTPS，禁止 `file://` 等协议

## 6. 不做

- 不做沙箱 / Docker 隔离
- 不做命令白名单
- 不做用户确认弹窗（信任 agent 的 tool_choice）
- 不做工具权限分级（后续可接 permissions 系统）

## 7. 验证

- [ ] `pnpm typecheck` 通过
- [ ] `pnpm build` 通过
- [ ] 聊天页说"列出当前目录的文件" → AI 调用 `list_dir` → 返回目录内容
- [ ] 说"读一下 package.json" → AI 调用 `file_read` → 返回文件内容
- [ ] 说"执行 ls -la" → AI 调用 `shell` → 返回输出
- [ ] 说"查一下 https://example.com" → AI 调用 `web_fetch` → 返回网页内容
- [ ] 尝试路径穿越（`../../etc/passwd`）→ 被拒绝

## 8. 回滚

- 删 5 个 tool 文件 + `buildRequestTools()` 里的 5 行 import/register 即可
