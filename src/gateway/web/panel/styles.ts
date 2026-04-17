export const PANEL_CSS = `
*, *::before, *::after { box-sizing: border-box; margin: 0; }
:root {
  --bg: #ffffff;
  --surface: #ffffff;
  --surface-2: #f6f7f9;
  --surface-3: #eef0f3;
  --border: #e4e7eb;
  --border-strong: #d0d5dc;
  --text: #1f2328;
  --text-2: #57606a;
  --text-3: #8c959f;
  --accent: #0a0a0a;
  --accent-hover: #2a2a2a;
  --green: #1a7f37;
  --green-bg: #dafbe1;
  --red: #cf222e;
  --red-bg: #ffebe9;
  --yellow: #9a6700;
  --yellow-bg: #fff8c5;
  --blue: #0969da;
  --blue-bg: #ddf4ff;
  --radius: 8px;
  --shadow-sm: 0 1px 2px rgba(31, 35, 40, 0.04);
  --shadow-md: 0 1px 3px rgba(31, 35, 40, 0.06), 0 1px 2px rgba(31, 35, 40, 0.04);
}

html, body, #root { height: 100%; }
body {
  font: 13px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", Roboto, sans-serif;
  background: var(--surface-2);
  color: var(--text);
  -webkit-font-smoothing: antialiased;
}
#root { display: flex; flex-direction: column; }
button { font: inherit; }
input, textarea, select { font: inherit; color: var(--text); }
a { color: var(--blue); text-decoration: none; }

/* Header */
.hdr {
  display: flex; align-items: center; gap: 14px;
  padding: 12px 24px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  position: sticky; top: 0; z-index: 10;
}
.hdr .brand { display: flex; align-items: center; gap: 8px; }
.hdr .brand-mark {
  width: 22px; height: 22px; border-radius: 6px;
  background: var(--accent); color: #fff;
  display: flex; align-items: center; justify-content: center;
  font-weight: 700; font-size: 11px; letter-spacing: 0.5px;
}
.hdr h1 { font-size: 14px; font-weight: 600; color: var(--text); }
.hdr .ver {
  font-size: 11px; color: var(--text-3); margin-left: 2px;
  padding: 2px 6px; background: var(--surface-3); border-radius: 4px;
}
.hdr .spacer { flex: 1; }
.hdr input.search {
  background: var(--surface-2); border: 1px solid var(--border);
  border-radius: 6px; padding: 5px 10px; width: 220px;
  transition: border-color 150ms, background 150ms;
}
.hdr input.search:focus {
  outline: none; border-color: var(--accent); background: var(--surface);
}
.status-dot {
  display: inline-flex; align-items: center; gap: 6px;
  font-size: 12px; color: var(--text-2);
}
.status-dot .dot {
  width: 8px; height: 8px; border-radius: 50%;
  background: var(--text-3); position: relative;
}
.status-dot .dot.ok { background: var(--green); }
.status-dot .dot.ok::after {
  content: ''; position: absolute; inset: -3px; border-radius: 50%;
  background: var(--green); opacity: 0.3;
  animation: pulse 1.8s ease-out infinite;
}
.status-dot .dot.err { background: var(--red); }
@keyframes pulse {
  0% { transform: scale(0.8); opacity: 0.35; }
  100% { transform: scale(1.9); opacity: 0; }
}

/* Layout */
.layout { display: flex; flex: 1; overflow: hidden; }
.sidebar {
  width: 220px; flex-shrink: 0;
  background: var(--surface);
  border-right: 1px solid var(--border);
  padding: 14px 10px;
  overflow-y: auto;
}
.sidebar .section {
  font-size: 11px; font-weight: 600; color: var(--text-3);
  padding: 14px 10px 6px;
  text-transform: uppercase; letter-spacing: 0.6px;
}
.sidebar .section:first-child { padding-top: 4px; }
.sidebar button.nav {
  display: flex; align-items: center; gap: 8px;
  width: 100%; text-align: left;
  background: transparent; border: 0;
  color: var(--text-2);
  padding: 7px 10px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 120ms, color 120ms;
  font-weight: 500;
}
.sidebar button.nav:hover { background: var(--surface-2); color: var(--text); }
.sidebar button.nav.active {
  background: var(--surface-3); color: var(--text);
  font-weight: 600;
}
.sidebar button.nav .icon { width: 14px; height: 14px; opacity: 0.75; flex-shrink: 0; }
.sidebar button.nav.active .icon { opacity: 1; }

.main { flex: 1; display: flex; flex-direction: column; overflow: hidden; background: var(--surface-2); }
.view { flex: 1; overflow-y: auto; padding: 24px 28px; }
.view-title { font-size: 18px; font-weight: 600; color: var(--text); margin-bottom: 4px; }
.view-subtitle { font-size: 13px; color: var(--text-2); margin-bottom: 20px; }

/* Cards */
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 20px;
  margin-bottom: 16px;
  box-shadow: var(--shadow-sm);
}
.card h3 {
  font-size: 14px; font-weight: 600; color: var(--text);
  margin-bottom: 12px;
  display: flex; align-items: center; gap: 8px;
}
.card h3 .count {
  font-size: 11px; font-weight: 500; color: var(--text-3);
  background: var(--surface-3);
  padding: 2px 7px; border-radius: 10px;
}
.card p.hint { color: var(--text-2); font-size: 12px; }

/* Rows / forms */
.row { display: flex; gap: 8px; align-items: center; margin: 10px 0; }
.row input, .row select, .row textarea {
  flex: 1;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 7px 10px;
  transition: border-color 120ms, box-shadow 120ms;
}
.row input:focus, .row select:focus, .row textarea:focus {
  outline: none; border-color: var(--accent);
  box-shadow: 0 0 0 3px rgba(10, 10, 10, 0.08);
}

/* Buttons */
.btn {
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  padding: 6px 14px;
  cursor: pointer;
  white-space: nowrap;
  font-weight: 500;
  transition: background 120ms, border-color 120ms, transform 80ms;
}
.btn:hover { background: var(--surface-2); border-color: var(--text-3); }
.btn:active { transform: translateY(0.5px); }
.btn.primary {
  background: var(--accent); border-color: var(--accent); color: #fff;
}
.btn.primary:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
.btn.danger {
  background: var(--red-bg); border-color: var(--red); color: var(--red);
}
.btn.danger:hover { background: #ffd7d2; }
.btn.ghost { border-color: transparent; background: transparent; color: var(--text-2); }
.btn.ghost:hover { background: var(--surface-2); color: var(--text); }
.btn.sm { padding: 4px 10px; font-size: 12px; }

/* Badges */
.badge {
  display: inline-flex; align-items: center;
  padding: 2px 8px; border-radius: 10px;
  font-size: 11px; font-weight: 600;
  border: 1px solid transparent;
}
.badge.green { background: var(--green-bg); color: var(--green); border-color: rgba(26, 127, 55, 0.2); }
.badge.red { background: var(--red-bg); color: var(--red); border-color: rgba(207, 34, 46, 0.2); }
.badge.yellow { background: var(--yellow-bg); color: var(--yellow); border-color: rgba(154, 103, 0, 0.2); }
.badge.blue { background: var(--blue-bg); color: var(--blue); border-color: rgba(9, 105, 218, 0.2); }
.badge.neutral { background: var(--surface-3); color: var(--text-2); border-color: var(--border); }

/* Tables */
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 8px 12px; border-bottom: 1px solid var(--border); }
th { color: var(--text-3); font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.4px; background: var(--surface-2); }
tr:last-child td { border-bottom: 0; }

/* Stat grid */
.stat-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 12px; margin: 4px 0 16px;
}
.stat-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 14px 16px;
  transition: border-color 120ms, box-shadow 120ms;
}
.stat-card:hover { border-color: var(--border-strong); box-shadow: var(--shadow-md); }
.stat-card .label {
  font-size: 11px; color: var(--text-3);
  text-transform: uppercase; letter-spacing: 0.5px; font-weight: 600;
  margin-bottom: 4px;
}
.stat-card .value {
  font-size: 26px; font-weight: 700; color: var(--text);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}
.stat-card.small .value { font-size: 14px; font-weight: 600; letter-spacing: 0; }

/* Skill grid */
.skill-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}
.skill-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 14px 16px;
  display: flex; flex-direction: column; gap: 6px;
  transition: border-color 120ms, box-shadow 120ms, transform 120ms;
  cursor: default;
}
.skill-card:hover { border-color: var(--border-strong); box-shadow: var(--shadow-md); }
.skill-card .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.skill-card .name { font-size: 14px; font-weight: 600; color: var(--text); }
.skill-card .desc {
  font-size: 12px; color: var(--text-2); line-height: 1.5;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  overflow: hidden;
}

/* Chat */
.chat-wrap { display: flex; flex-direction: column; height: 100%; }
.chat-area {
  flex: 1; overflow-y: auto; padding: 20px 28px;
  display: flex; flex-direction: column; gap: 12px;
  background: var(--surface-2);
}
.msg {
  max-width: 720px;
  padding: 9px 14px;
  border-radius: 12px;
  white-space: pre-wrap; word-break: break-word;
  font-size: 13px; line-height: 1.55;
}
.msg-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-start;
}
.msg-wrap.assistant { align-self: flex-start; }
.msg.user { align-self: flex-end; background: var(--accent); color: #fff; }
.msg.assistant { align-self: flex-start; background: var(--surface); border: 1px solid var(--border); color: var(--text); box-shadow: var(--shadow-sm); }
.msg.system { align-self: center; color: var(--text-3); font-size: 12px; background: transparent; }
.msg-actions {
  display: flex;
  gap: 6px;
  padding-left: 4px;
}
.chat-bar {
  display: flex; gap: 8px; padding: 12px 16px;
  border-top: 1px solid var(--border); background: var(--surface);
}
.chat-bar textarea {
  flex: 1; min-height: 40px; max-height: 160px; resize: vertical;
  background: var(--surface); border: 1px solid var(--border);
  border-radius: 6px; padding: 8px 10px;
}
.chat-bar textarea:focus {
  outline: none; border-color: var(--accent);
  box-shadow: 0 0 0 3px rgba(10, 10, 10, 0.08);
}
.chat-actions {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}

/* Empty / Error states */
.empty, .error-block {
  text-align: center; padding: 40px 20px;
  color: var(--text-3); font-size: 13px;
}
.empty .icon { font-size: 28px; margin-bottom: 8px; opacity: 0.5; }
.error-block { color: var(--red); }

/* Skeleton */
.skeleton {
  background: linear-gradient(90deg, var(--surface-3) 0%, var(--surface-2) 50%, var(--surface-3) 100%);
  background-size: 200% 100%;
  animation: shimmer 1.4s infinite;
  border-radius: 4px;
}
@keyframes shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

/* Chat toolbar */
.chat-toolbar {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}
.chat-toolbar select {
  background: var(--surface-2); border: 1px solid var(--border);
  border-radius: 6px; padding: 4px 8px; font-size: 12px;
  cursor: pointer; max-width: 200px;
}
.chat-toolbar select:focus { outline: none; border-color: var(--accent); }
.chat-toolbar-status {
  margin-left: auto;
  font-size: 12px;
  color: var(--text-3);
}

/* Detail panel (inline expand) */
.detail-panel {
  margin-top: 8px; padding: 12px;
  background: var(--surface-2); border-radius: 6px;
  border: 1px solid var(--border);
}
.detail-panel pre {
  white-space: pre-wrap; word-break: break-word;
  font-size: 12px; color: var(--text-2);
  max-height: 240px; overflow-y: auto;
  background: var(--surface); padding: 10px; border-radius: 4px;
  border: 1px solid var(--border);
}
.debug-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 12px;
}
.preview-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.preview-item {
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface-2);
  padding: 10px 12px;
}
.preview-meta {
  font-size: 11px;
  color: var(--text-3);
  margin-bottom: 6px;
}
.mono-block {
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 12px;
  color: var(--text-2);
  font-family: "SF Mono", "Cascadia Code", "Consolas", monospace;
}

/* Tool grid */
.tool-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 10px;
}
.tool-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 12px 14px;
  display: flex; flex-direction: column; gap: 4px;
  transition: border-color 120ms, box-shadow 120ms;
}
.tool-card:hover { border-color: var(--border-strong); box-shadow: var(--shadow-md); }
.tool-card .tool-name {
  font-size: 13px; font-weight: 600; color: var(--text);
  font-family: "SF Mono", "Cascadia Code", "Consolas", monospace;
}
.tool-card .tool-desc {
  font-size: 12px; color: var(--text-2); line-height: 1.5;
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical;
  overflow: hidden;
}

/* Service status list */
.service-list {
  display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0;
}
.service-tag {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 4px 10px; border-radius: 6px;
  font-size: 12px; font-weight: 500;
  background: var(--green-bg); color: var(--green);
  border: 1px solid rgba(26, 127, 55, 0.15);
}
.service-tag.inactive {
  background: var(--surface-3); color: var(--text-3);
  border-color: var(--border);
}
.service-tag .sv-dot {
  width: 6px; height: 6px; border-radius: 50%; background: currentColor;
}

/* Toggle switch */
.toggle-switch {
  width: 44px; height: 24px; border-radius: 12px;
  background: var(--border-strong); cursor: pointer;
  position: relative; transition: background 200ms;
  flex-shrink: 0;
}
.toggle-switch.on { background: var(--blue); }
.toggle-knob {
  width: 18px; height: 18px; border-radius: 50%;
  background: #fff; position: absolute; top: 3px; left: 3px;
  transition: left 200ms; box-shadow: 0 1px 3px rgba(0,0,0,0.15);
}
.toggle-switch.on .toggle-knob { left: 23px; }
`;
