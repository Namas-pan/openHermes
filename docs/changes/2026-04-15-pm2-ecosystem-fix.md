# 变更文档：修复 PM2 启动脚本路径

- 日期：2026-04-15
- 范围：`ecosystem.config.cjs`

## 背景

PM2 启动 `openhermes` 报错 `ERR_MODULE_NOT_FOUND: dist/pm2-start.cjs`。
实际构建产物仅有 `dist/index.js`（ESM，来自 `tsdown`），从未生成过 `pm2-start.cjs`。

## 方案

修改 `ecosystem.config.cjs`：

- `script`: `dist/pm2-start.cjs` → `dist/index.js`
- 新增 `interpreter: "node"`（显式，避免 PM2 按扩展名猜测）
- 路径改为相对路径 `./dist/index.js`，避免硬编码 WSL 绝对路径，便于跨环境启动

其他字段（env、autorestart、max_restarts 等）保持不变。

## 影响

- 只动 PM2 配置，不改运行时代码，不影响 `pnpm dev` / `pnpm build`。
- 生效需：`pm2 delete openhermes && pm2 start ecosystem.config.cjs`（或 `pm2 reload`）。

## 回滚

`git checkout ecosystem.config.cjs` 即可。
