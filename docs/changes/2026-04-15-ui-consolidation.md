# 变更文档：统一到 Control Panel，优化样式与 Skills 视图

- 日期：2026-04-15
- 目标：去掉 `web/` SPA，统一用服务端渲染的 Control Panel；优化整体视觉；补充 Skills 视图

---

## 1. 下线 SPA

- 删除 `src/gateway/server.ts:237-239` 的 `serveStatic(web/dist)` 挂载。
- 删除 import `INDEX_HTML`（`src/gateway/server.ts:38`）及相关未使用代码（`src/gateway/web/index.ts` 若仅为旧 SPA 所用则一并删除，需先确认引用）。
- `web/` 目录**暂不删除**（保留源码防回退），但从根 `package.json` 的 `build:all` / `build:web` 脚本里摘掉，构建链不再产出 `web/dist`。
- `/` 和 `/panel` 全部返回 `renderControlPanel()`；`/panel` 路由可保留作为别名。

**路由最终形态**（`src/gateway/server.ts:226-245` 附近）：

```ts
app.get("/",       (c) => c.html(panelHtml()));
app.get("/panel",  (c) => c.html(panelHtml()));
app.get("/favicon.ico", (c) => c.body(null, 204));
```

## 2. Control Panel 视觉优化（`src/gateway/web/panel/app.ts`）

现状问题：颜色饱和度低、信息层级弱、stat-card 朴素、无 loading/空态、侧边栏分组字号过小。

**调整项**：

| 维度 | 现状 | 优化 |
|---|---|---|
| 配色 | GitHub dark 风 | **整体切换为亮色主题**：白底 `#ffffff` + 浅灰 surface `#f6f7f9` + 深灰文字 `#1f2328`；accent 用纯黑 `#0a0a0a`（参考 Linear / Vercel） |
| 间距 | 12-16px 偏紧 | 主区 padding 24px，card 16→20px，row 间距 12px |
| 字体 | 13px | 正文 13px 不变；h3 14→15px semibold；侧栏分组 10→11px |
| Header | 纯色条 | 添加底部 1px 渐变分隔线，健康点动画（小脉冲） |
| Sidebar | 静态列表 | active 项左侧竖条 2→3px + 轻微左内阴影；hover 过渡 150ms |
| Card | 扁平 | 加 subtle 阴影 `0 1px 2px rgba(0,0,0,.3)`，边框改 `rgba(255,255,255,.06)` |
| Stat card | 居中大数字 | 左对齐：label 上、value 下（24px→28px，tabular-nums），hover 边框高亮 |
| Button | 扁平方块 | primary 黑底白字；secondary 白底深字 + 边框；圆角 6→8px；加 `:active` 按压 |
| Badge | 色块 | 加 1px 内描边，更清晰 |
| 消息气泡 | 基本可用 | 用户气泡黑底白字；assistant 白底 + 1px 边框 |
| Loading / Empty | 无 | 统一 Skeleton（闪烁条）与空态占位（灰色图标 + 文案） |

**不改**：整体布局（左侧栏 + 主视图）、tab 切换逻辑、h() 渲染函数、API 调用路径。

## 3. Skills 视图

现在 `/api/skills` 已有，但 Panel 侧边栏**没有 Skills tab**，功能不可见。

**新增**：
- 侧栏"智能"分组下加 `sidebarBtn('skills', '技能')`。
- `renderSkills()`：加载 `/api/skills`，网格展示（`name`、`version` badge、`description`）；空态"暂无技能加载"；出错显示 error。
- 每张卡片右上角显示 version badge（blue），名称 15px semibold，描述 2 行省略。

## 4. 范围边界

- **不动**：API 路由、SkillLoader、会话/搜索逻辑、配置加载。
- **不引入**：构建步骤、外部 CSS 框架、前端依赖。继续保持 SSR 单文件 + 原生 JS。
- **影响**：Windows 浏览器访问 `http://localhost:8787/` 看到的是全新 Control Panel（带 Skills 视图），SPA 聊天不再提供。

## 5. 回滚

- 恢复 `server.ts` 里 `serveStatic` 挂载 + 路由顺序即可恢复 SPA。
- `app.ts` 变更单文件替换，`git checkout` 一键回滚。

## 6. 验证清单

- [ ] `pnpm build` 无报错，`web/dist` 不再被构建链要求
- [ ] `pm2 restart openhermes` 后 `/` 返回 Control Panel 新样式
- [ ] 侧栏"技能"可点击，展示 `/api/skills` 数据
- [ ] `/panel` 别名可访问
- [ ] 健康点 `.ok` 正常亮起
- [ ] DevTools Console 无红色报错
