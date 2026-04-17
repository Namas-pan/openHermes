# 变更文档：项目整理 / 清理

- 日期：2026-04-15
- 目标：下线 SPA 后的一次性清理 + 修正构建脚本 + 归档过期设计文档

---

## 1. 删除 SPA 遗留（web/ 整个目录）

背景：已统一到服务端渲染 Control Panel，`web/` 下 React SPA 不再被使用。

- 删除 `web/`（含 `src/`、`dist/`、`node_modules/`、`package.json`、`vite.config.ts`、`tailwind.config.*` 等）
- 预计释放 ~200MB+（主要是 `web/node_modules`）

风险：极低。Control Panel 已切换且验证过能访问。

## 2. 清理 `dist/` 下历史哈希产物

现状（`dist/` 当前内容）：
- `anthropic-{Bz_fihVQ, Crz9dttj}.js` ×2 版本
- `cli-{DrBorBIw, D_JTgkwq}.js` ×2 版本
- `engine-{O7w7TQ0a, ZHlDVIHy}.js` ×2 版本
- `openai-{CYSyJolw, DAuHcVo3}.js` ×2 版本
- `tool-registry-{CPqx2fYz, CeucOl3e}.js` ×2 版本

处置：
- **整个 `dist/` 清掉后重新 `pnpm build`**，确保只保留最新一份哈希。
- 保留 `dist/pm2-start.cjs`（PM2 启动器）— 构建不会自动生成，需要单独处理。

### pm2-start.cjs 去哪里

当前它放在 `dist/` 下，每次 `pnpm build` 会被清掉（已踩过一次坑）。两个方案：

- **A（推荐）**：挪到项目根 `pm2-start.cjs`，更新 `ecosystem.config.cjs` 的 `script` 路径；`pnpm build` 不再影响它。
- **B**：保留在 `dist/`，在 `pnpm build` 后手动/脚本恢复。

选 A。附带修改 `ecosystem.config.cjs`:
```js
script: "./pm2-start.cjs",
```
并更新 `pm2-start.cjs` 里硬编码的 `dist/index.js` 路径为相对路径 `./dist/index.js`（便于跨机器）。

## 3. package.json 脚本清理

当前：
```json
"build:web": "pnpm -C web build",
"build:all": "pnpm build:web && pnpm build",
```

这两条指向已删除的 `web/`。处置：**移除 `build:web` 和 `build:all`**，只保留 `build`。

## 4. tsconfig 清理

- 检查 `tsconfig.json` 的 `include`/`exclude` 是否仍引用 `web/`，若引用则移除。

## 5. 文档归档（docs/）

现状：根目录 19 份 `.md`，多为 Phase 1/2/3 期间的设计稿与规划，命名杂乱。

处置：
- 新建 `docs/archive/`
- **移入** 以下显属"历史设计/规划"文档：
  - `agent-retry-design.md`
  - `agent-testing.md`
  - `autonomous-design.md`
  - `ci-design.md`
  - `config-redesign.md`
  - `extensions-skills-design.md`
  - `full-capability-roadmap.md`
  - `gap-fill-plan.md`
  - `mcp-design.md`
  - `next-phase.md`
  - `phase2-channels-cron.md`
  - `phase3-parallel-todo.md`
  - `platform-roadmap.md`
  - `subagent-design.md`
  - `web-ui-design.md`
  - `web-ui-phase2-design.md`
- **保留**在 `docs/` 根：
  - `ARCHITECTURE.md`（当前架构，常读）
  - `changes/`（变更日志，保持活跃）
  - `plans/`（如仍在用）
- **删除**：`readme-draft.md`（草稿，若无价值内容）—— 先打开看一眼再决定。

## 6. 其他

- `node_modules/` 下的 `lint.log`：在依赖内部，不动。
- 未发现 `.bak`/`.old`/`*.log` 等明显垃圾。
- 依赖粗扫无明显冗余。

## 7. 执行顺序（确认后按此执行）

1. 挪 `pm2-start.cjs` 到项目根，改路径为相对 `./dist/index.js`
2. 改 `ecosystem.config.cjs` 的 `script` 为 `./pm2-start.cjs`
3. 删除 `web/` 整个目录
4. 删除 `dist/` 下旧产物（或 `rm -rf dist && pnpm build`）
5. 清理 `package.json` 的 `build:web` / `build:all`
6. 查看并决定 `docs/readme-draft.md` 保留与否
7. 创建 `docs/archive/` 并移入历史设计文档
8. `pm2 restart openhermes` 验证

## 8. 回滚

- `web/` 删除前无法一键恢复（项目非 git repo），**建议先 zip 备份** `web/` 到 `backup-web-2026-04-15.zip` 放项目外或加入 .gitignore 忽略目录。
- 其他改动均可从本文档手工还原。
