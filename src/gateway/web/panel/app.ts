/** Control Panel — server-side rendered single-file UI. Light theme. */
import { PANEL_CSS } from "./styles.js";
import { PANEL_AGENT_DEBUG_VIEW } from "./views/agent-debug.js";
import { PANEL_APPROVALS_VIEW } from "./views/approvals.js";
import { PANEL_CAPABILITIES_VIEW } from "./views/capabilities.js";
import { PANEL_INSIGHTS_VIEW } from "./views/insights.js";
import { PANEL_SYSTEM_VIEW } from "./views/system.js";
import { PANEL_WORKERS_VIEW } from "./views/workers.js";

export interface PanelConfig {
  apiBase: string;
  serviceToken?: string;
  version: string;
}

export function renderControlPanel(config: PanelConfig): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>OpenHermes Panel</title>
<style>${PANEL_CSS}</style>
</head>
<body>
<div id="root"></div>
<script>
window.__OH_CONFIG__ = ${JSON.stringify(config)};
${PANEL_JS}
</script>
</body>
</html>`;
}

const PANEL_JS = `
(function(){
  const C = window.__OH_CONFIG__;
  const R = document.getElementById('root');
  let activeTab = 'chat';
  let sessionId = null;
  let chatHistory = [];
  let chatDraft = '';
  let lastAgentDebug = null;
  let selectedSkill = null;
  let healthOk = false;
  let cachedSkills = null;
  let cachedVoiceInfo = null;
  let voiceInputActive = false;
  let browserRecognition = null;

  const NAV = [
    { group: '核心', items: [
      { id: 'chat', label: '聊天', icon: '💬' },
      { id: 'sessions', label: '会话', icon: '📋' },
      { id: 'search', label: '搜索', icon: '🔍' },
    ]},
    { group: '管理', items: [
      { id: 'tools', label: '工具', icon: '🔧' },
      { id: 'approvals', label: '审批中心', icon: '✅' },
      { id: 'skills', label: '技能', icon: '⚡' },
      { id: 'extensions', label: '扩展', icon: '🧩' },
      { id: 'channels', label: '通道管理', icon: '🔌' },
      { id: 'workers', label: 'Workers', icon: '⚙️' },
    ]},
    { group: '系统', items: [
      { id: 'system', label: '系统状态', icon: '📊' },
      { id: 'agent-debug', label: 'Agent 调试', icon: '🧪' },
      { id: 'capabilities', label: '能力调试', icon: '🧭' },
      { id: 'insights', label: '洞察', icon: '📈' },
      { id: 'learning', label: '自学习', icon: '🧠' },
      { id: 'pairing', label: '设备配对', icon: '🔗' },
      { id: 'permissions', label: '权限', icon: '🔐' },
    ]},
  ];

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) Object.entries(attrs).forEach(([k,v]) => {
      if (v === null || v === undefined || v === false) return;
      if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'className') el.className = v;
      else el.setAttribute(k, v);
    });
    children.flat().forEach(c => {
      if (c === null || c === undefined || c === false) return;
      if (typeof c === 'string' || typeof c === 'number') el.appendChild(document.createTextNode(c));
      else el.appendChild(c);
    });
    return el;
  }

  const _tk = "service" + "Token";
  let userToken = C[_tk] || null;

  function withAuthHeaders(headers) {
    return userToken ? { ...headers, 'X-Service-Token': userToken } : headers;
  }

  async function api(path, init) {
    const hdr = { 'Content-Type': 'application/json' };
    const res = await fetch(C.apiBase + path, { ...init, headers: withAuthHeaders({ ...hdr, ...(init && init.headers || {}) }) });
    if (res.status === 401 || res.status === 403) {
      // Prompt for token if not set
      if (!userToken) {
        const t = prompt('此 API 需要认证，请输入 Service Token：');
        if (t) { userToken = t; return api(path, init); }
      }
      throw new Error('认证失败：请检查 Service Token 是否正确');
    }
    if (!res.ok) throw new Error(res.status + ': ' + await res.text());
    return res.json();
  }

  async function getVoiceInfo(force) {
    if (cachedVoiceInfo && !force) return cachedVoiceInfo;
    try {
      cachedVoiceInfo = await api('/api/voice/voices');
    } catch {
      cachedVoiceInfo = { enabled: false, voices: [], ttsProvider: null, sttProvider: null, language: null };
    }
    return cachedVoiceInfo;
  }

  function getSpeechRecognitionCtor() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function pushSystemMessage(text) {
    chatHistory.push({ role: 'system', content: text });
    render();
  }

  function stopVoiceInput(skipRender) {
    if (browserRecognition) {
      browserRecognition.onend = null;
      browserRecognition.onerror = null;
      browserRecognition.onresult = null;
      browserRecognition.stop();
      browserRecognition = null;
    }
    voiceInputActive = false;
    if (!skipRender) render();
  }

  function toggleVoiceInput(updateDraft) {
    const Recognition = getSpeechRecognitionCtor();
    if (!Recognition) {
      pushSystemMessage('当前浏览器不支持语音输入');
      return;
    }
    if (voiceInputActive) {
      stopVoiceInput();
      return;
    }
    const recognition = new Recognition();
    browserRecognition = recognition;
    voiceInputActive = true;
    recognition.lang = 'zh-CN';
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = event => {
      const transcript = Array.from(event.results || [])
        .map(result => result && result[0] ? result[0].transcript : '')
        .join(' ')
        .trim();
      if (transcript) updateDraft(transcript);
    };
    recognition.onerror = event => {
      stopVoiceInput(true);
      pushSystemMessage('语音输入失败: ' + ((event && event.error) || 'unknown'));
    };
    recognition.onend = () => {
      browserRecognition = null;
      voiceInputActive = false;
      if (activeTab === 'chat') render();
    };
    recognition.start();
    render();
  }

  async function playTextAsSpeech(text, button) {
    const previous = button ? button.textContent : null;
    if (button) {
      button.disabled = true;
      button.textContent = '朗读中...';
    }
    try {
      const res = await fetch(C.apiBase + '/api/voice/synthesize', {
        method: 'POST',
        headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ text }),
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        try {
          const audio = new Audio(url);
          await new Promise((resolve, reject) => {
            audio.onended = resolve;
            audio.onerror = () => reject(new Error('音频播放失败'));
            audio.play().catch(reject);
          });
          return;
        } finally {
          URL.revokeObjectURL(url);
        }
      }

      if ('speechSynthesis' in window) {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'zh-CN';
        await new Promise((resolve, reject) => {
          utterance.onend = resolve;
          utterance.onerror = () => reject(new Error('浏览器朗读失败'));
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(utterance);
        });
        return;
      }

      throw new Error('服务端语音不可用');
    } catch (e) {
      pushSystemMessage('语音播放失败: ' + e.message);
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = previous || '朗读';
      }
    }
  }

  function render() {
    R.innerHTML = '';
    R.appendChild(renderHeader());
    R.appendChild(renderBody());
  }

  function renderHeader() {
    const tokenBtn = h('button', {
      className: 'btn sm' + (userToken ? '' : ' danger'),
      onClick: () => {
        const t = prompt('设置 Service Token（留空清除）：', userToken || '');
        userToken = t ? t.trim() : null;
        render();
      },
    }, userToken ? 'Token 已设置' : '设置 Token');

    return h('div', { className: 'hdr' },
      h('div', { className: 'brand' },
        h('div', { className: 'brand-mark' }, 'OH'),
        h('h1', {}, 'OpenHermes'),
        h('span', { className: 'ver' }, 'v' + C.version),
      ),
      h('div', { className: 'spacer' }),
      tokenBtn,
      h('div', { className: 'status-dot', style: { marginLeft: '10px' } },
        h('span', { className: 'dot' + (healthOk ? ' ok' : '') }),
        h('span', {}, healthOk ? '运行中' : '检测中'),
      ),
    );
  }

  function renderBody() {
    return h('div', { className: 'layout' },
      renderSidebar(),
      h('div', { className: 'main' }, renderView()),
    );
  }

  function renderSidebar() {
    const sb = h('div', { className: 'sidebar' });
    NAV.forEach(section => {
      sb.appendChild(h('div', { className: 'section' }, section.group));
      section.items.forEach(item => {
        sb.appendChild(h('button', {
          className: 'nav' + (item.id === activeTab ? ' active' : ''),
          onClick: () => { if (item.id !== 'chat') stopVoiceInput(true); activeTab = item.id; render(); },
        }, h('span', { className: 'icon' }, item.icon), item.label));
      });
    });
    return sb;
  }

  function renderView() {
    switch (activeTab) {
      case 'chat': return renderChat();
      case 'sessions': return renderSessions();
      case 'search': return renderSearch();
      case 'tools': return renderTools();
      case 'approvals': return renderApprovals();
      case 'skills': return renderSkills();
      case 'extensions': return renderExtensions();
      case 'channels': return renderChannels();
      case 'workers': return renderWorkers();
      case 'system': return renderSystem();
      case 'agent-debug': return renderAgentDebug();
      case 'capabilities': return renderCapabilities();
      case 'insights': return renderInsights();
      case 'learning': return renderLearning();
      case 'pairing': return renderPairing();
      case 'permissions': return renderPermissions();
      default: return h('div', { className: 'view' }, 'Select a tab');
    }
  }

  function viewHeader(title, subtitle) {
    return [
      h('div', { className: 'view-title' }, title),
      subtitle ? h('div', { className: 'view-subtitle' }, subtitle) : null,
    ];
  }

  function fmtDate(ts) {
    if (!ts) return '—';
    return new Date(ts * 1000).toLocaleString('zh-CN');
  }
  function fmtRelTime(ts) {
    if (!ts) return '—';
    const s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60) return s + ' 秒前';
    if (s < 3600) return Math.floor(s / 60) + ' 分前';
    if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
    return Math.floor(s / 86400) + ' 天前';
  }

  // ── Chat (with session + skill selectors) ──
  function renderChat() {
    const area = h('div', { className: 'chat-area' });
    if (!chatHistory.length) {
      area.appendChild(h('div', { className: 'empty' },
        h('div', { className: 'icon' }, '💬'),
        h('div', {}, sessionId ? '这个会话还没有消息' : '选择或新建一个会话开始对话'),
      ));
    } else {
      chatHistory.forEach((m, idx) => {
        if (m.role === 'assistant') {
          area.appendChild(h('div', { className: 'msg-wrap assistant' },
            h('div', { className: 'msg assistant' }, m.content),
            h('div', { className: 'msg-actions' },
              h('button', {
                className: 'btn sm ghost',
                onClick: (event) => playTextAsSpeech(m.content, event.currentTarget),
              }, '朗读'),
            ),
          ));
          return;
        }
        area.appendChild(h('div', { className: 'msg ' + m.role, 'data-idx': String(idx) }, m.content));
      });
    }

    // toolbar: session selector + skill selector + new session btn
    const sessionSel = h('select', { onChange: async () => {
      const v = sessionSel.value;
      if (v === '__new__') {
        sessionId = null; chatHistory = []; chatDraft = ''; lastAgentDebug = null; selectedSkill = null; stopVoiceInput(true); render(); return;
      }
      sessionId = v;
      chatDraft = '';
      lastAgentDebug = null;
      try {
        const msgs = await api('/api/sessions/' + encodeURIComponent(v) + '/messages?limit=200');
        chatHistory = (Array.isArray(msgs) ? msgs : []).filter(m => m.content).map(m => ({ role: m.role, content: m.content }));
      } catch (e) { chatHistory = []; }
      render();
    }});
    // populate sessions async
    sessionSel.appendChild(h('option', { value: '__new__' }, '+ 新会话'));
    api('/api/sessions?limit=20').then(r => {
      (r.sessions || []).forEach(s => {
        const label = (s.title || s.id) + ' (' + (s.messageCount || 0) + ' 条)';
        sessionSel.appendChild(h('option', { value: s.id, selected: s.id === sessionId }, label));
      });
    }).catch(() => {});

    const skillSel = h('select', { onChange: () => {
      selectedSkill = skillSel.value === '__none__' ? null : skillSel.value;
    }});
    skillSel.appendChild(h('option', { value: '__none__' }, '不使用技能'));
    // load skills once and cache
    const loadSkills = async () => {
      if (cachedSkills) return cachedSkills;
      try { const r = await api('/api/skills'); cachedSkills = r.skills || []; } catch { cachedSkills = []; }
      return cachedSkills;
    };
    loadSkills().then(skills => {
      skills.forEach(s => {
        skillSel.appendChild(h('option', { value: s.name, selected: s.name === selectedSkill }, s.name + (s.version ? ' v' + s.version : '')));
      });
    });

    const input = h('textarea', { placeholder: '输入消息，Enter 发送，Shift+Enter 换行...' });
    input.value = chatDraft;
    input.addEventListener('input', () => {
      chatDraft = input.value;
    });
    const updateDraft = (text) => {
      chatDraft = text;
      input.value = text;
      input.focus();
    };
    const send = async () => {
      const text = input.value.trim(); if (!text) return;
      chatDraft = '';
      input.value = '';
      stopVoiceInput(true);
      chatHistory.push({ role: 'user', content: text });
      render();
      try {
        if (!sessionId) {
          const s = await api('/api/sessions', { method: 'POST', body: JSON.stringify({ userId: 'panel', source: 'web', title: text.slice(0, 40) }) });
          sessionId = s.id;
        }
        const body = { message: text, sessionId, debug: true };
        if (selectedSkill) body.skill = selectedSkill;
        const r = await api('/api/chat', { method: 'POST', body: JSON.stringify(body) });
        lastAgentDebug = r.debug || null;
        chatHistory.push({ role: 'assistant', content: r.content || '(空回复)' });
      } catch (e) {
        chatHistory.push({ role: 'system', content: 'Error: ' + e.message });
      }
      render();
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });

    const voiceButton = h('button', {
      className: 'btn',
      title: getSpeechRecognitionCtor() ? '使用浏览器语音识别填入输入框' : '当前浏览器不支持语音输入',
      disabled: !getSpeechRecognitionCtor(),
      onClick: () => toggleVoiceInput(updateDraft),
    }, voiceInputActive ? '停止录音' : '语音输入');

    getVoiceInfo().then(() => {});

    return h('div', { className: 'chat-wrap' },
      h('div', { className: 'chat-toolbar' },
        h('span', { style: { fontSize: '12px', color: 'var(--text-3)' } }, '会话:'),
        sessionSel,
        h('span', { style: { fontSize: '12px', color: 'var(--text-3)', marginLeft: '8px' } }, '技能'),
        skillSel,
        h('span', { className: 'chat-toolbar-status' }, voiceInputActive ? '语音输入中' : '文本 / 语音'),
      ),
      area,
      h('div', { className: 'chat-bar' },
        input,
        h('div', { className: 'chat-actions' },
          voiceButton,
          h('button', { className: 'btn primary', onClick: send }, '发送'),
        ),
      ),
    );
  }

  // ── Sessions (real list) ──
  function renderSessions() {
    const wrap = h('div');
    wrap.appendChild(h('div', { className: 'skeleton', style: { height: '120px' } }));

    const load = async () => {
      wrap.innerHTML = '';
      wrap.appendChild(h('div', { className: 'skeleton', style: { height: '120px' } }));
      try {
        const r = await api('/api/sessions?limit=50');
        wrap.innerHTML = '';
        const sessions = r.sessions || [];
        if (!sessions.length) {
          wrap.appendChild(h('div', { className: 'card' },
            h('div', { className: 'empty' }, h('div', { className: 'icon' }, '📋'), '暂无会话记录'),
          ));
          return;
        }
        const tbl = h('table');
        tbl.appendChild(h('tr', {}, h('th', {}, '标题'), h('th', {}, '模型'), h('th', {}, '消息数'), h('th', {}, '创建时间'), h('th', {}, '操作')));
        sessions.forEach(s => {
          tbl.appendChild(h('tr', {},
            h('td', { style: { maxWidth: '260px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, s.title || s.id),
            h('td', {}, h('code', { style: { fontSize: '12px' } }, s.model || '—')),
            h('td', {}, String(s.messageCount || 0)),
            h('td', { style: { fontSize: '12px', color: 'var(--text-2)' } }, fmtDate(s.startedAt)),
            h('td', {},
              h('button', { className: 'btn sm', onClick: () => {
                sessionId = s.id; chatDraft = ''; lastAgentDebug = null; activeTab = 'chat'; render();
              }}, '加载'),
              h('button', { className: 'btn sm danger', style: { marginLeft: '4px' }, onClick: async () => {
                if (!confirm('确定删除该会话？')) return;
                await api('/api/sessions/' + encodeURIComponent(s.id), { method: 'DELETE' });
                if (sessionId === s.id) { sessionId = null; chatHistory = []; }
                load();
              }}, '删除'),
            ),
          ));
        });
        wrap.appendChild(h('div', { className: 'card' },
          h('h3', {}, '会话列表', h('span', { className: 'count' }, String(sessions.length))),
          tbl,
        ));
      } catch (e) {
        wrap.innerHTML = '';
        wrap.appendChild(h('div', { className: 'card' }, h('div', { className: 'error-block' }, '加载失败: ' + e.message)));
      }
    };

    load();
    return h('div', { className: 'view' },
      ...viewHeader('会话管理', '查看、继续或删除历史对话'),
      h('div', { style: { display: 'flex', gap: '8px', marginBottom: '12px' } },
        h('button', { className: 'btn sm', onClick: load }, '刷新'),
      ),
      wrap,
    );
  }

  // ── Search ──
  function renderSearch() {
    const query = h('input', { placeholder: '搜索关键词...' });
    const results = h('div', { style: { marginTop: '12px' } });
    const doSearch = async () => {
      const q = query.value.trim(); if (!q) return;
      results.innerHTML = '';
      results.appendChild(h('div', { className: 'skeleton', style: { height: '48px', marginBottom: '8px' } }));
      try {
        const r = await api('/api/search?q=' + encodeURIComponent(q));
        results.innerHTML = '';
        const list = Array.isArray(r.results) ? r.results : [];
        if (!list.length) {
          results.appendChild(h('div', { className: 'empty' }, h('div', { className: 'icon' }, '🔍'), '无匹配结果'));
        } else {
          list.forEach(s => results.appendChild(h('div', { className: 'card' },
            h('div', { style: { fontSize: '12px', color: 'var(--text-3)', marginBottom: '4px' } }, s.sessionId || ''),
            h('div', {}, (s.contentSnippet || '').slice(0, 300)),
          )));
        }
      } catch (e) {
        results.innerHTML = '';
        results.appendChild(h('div', { className: 'error-block' }, e.message));
      }
    };
    query.addEventListener('keydown', e => { if (e.key === 'Enter') doSearch(); });
    return h('div', { className: 'view' },
      ...viewHeader('全文搜索', '在所有会话消息中查找内容'),
      h('div', { className: 'card' },
        h('div', { className: 'row' }, query, h('button', { className: 'btn primary', onClick: doSearch }, '搜索')),
      ),
      results,
    );
  }

  // ── Channels ──
  function renderChannels() {
    const wrap = h('div');
    const body = h('div');
    wrap.appendChild(body);

    const load = async () => {
      body.innerHTML = '';
      body.appendChild(h('div', { className: 'skeleton', style: { height: '120px' } }));
      try {
        const r = await api('/api/channels');
        body.innerHTML = '';
        const channels = r.channels || [];
        if (!channels.length) {
          body.appendChild(h('div', { className: 'card' },
            h('div', { className: 'empty' },
              h('div', { className: 'icon' }, '🔌'),
              h('div', {}, '配置文件中暂未启用任何通道'),
              h('div', { className: 'hint', style: { marginTop: '8px' } }, '在 openhermes.json5 的 channels.* 下添加凭证后重启'),
            ),
          ));
          return;
        }
        const tbl = h('table');
        tbl.appendChild(h('tr', {},
          h('th', {}, 'ID'), h('th', {}, '平台'), h('th', {}, '状态'),
          h('th', {}, '最后事件'), h('th', {}, '最后回复'),
          h('th', {}, '失败 / 重试'), h('th', {}, '最近错误'), h('th', {}, '操作'),
        ));
        channels.forEach(ch => {
          const now = Date.now();
          const inBackoff = ch.backoffUntil && ch.backoffUntil > now;
          const statusBadge = ch.health === 'healthy'
            ? h('span', { className: 'badge green' }, '健康')
            : ch.health === 'degraded'
              ? h('span', { className: 'badge yellow' }, inBackoff ? '退避中' : '降级')
              : ch.connected
                ? h('span', { className: 'badge yellow' }, '已连接')
                : h('span', { className: 'badge neutral' }, '已停止');
          const recentErrorText = ch.lastError
            || (Array.isArray(ch.recentErrors) && ch.recentErrors.length ? ch.recentErrors[0].message : '')
            || '—';
          const recentErrorTitle = Array.isArray(ch.recentErrors) && ch.recentErrors.length
            ? ch.recentErrors.map(err => '[' + err.phase + '] ' + err.message).join('\n')
            : (ch.lastError || '');
          const actionBtn = ch.connected
            ? h('button', { className: 'btn sm danger', onClick: async () => {
                try { await api('/api/channels/' + encodeURIComponent(ch.id) + '/stop', { method: 'POST' }); load(); }
                catch (e) { alert('停止失败: ' + e.message); }
              }}, '停止')
            : h('button', { className: 'btn sm primary', onClick: async () => {
                try { await api('/api/channels/' + encodeURIComponent(ch.id) + '/start', { method: 'POST' }); load(); }
                catch (e) { alert('启动失败: ' + e.message); }
              }}, '启动');
          tbl.appendChild(h('tr', {},
            h('td', {}, h('code', { style: { fontSize: '12px' } }, ch.id)),
            h('td', {}, ch.platform),
            h('td', {}, statusBadge),
            h('td', { style: { color: 'var(--text-2)', fontSize: '12px' } }, fmtRelTime(ch.lastEventAt)),
            h('td', { style: { color: 'var(--text-2)', fontSize: '12px' } }, fmtRelTime(ch.lastReplyAt)),
            h('td', { style: { fontSize: '12px', color: 'var(--text-2)' } },
              (ch.failureCount || 0) + ' / ' + (ch.retryCount || 0)),
            h('td', { style: { color: 'var(--red)', fontSize: '12px', maxWidth: '260px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: recentErrorTitle }, recentErrorText),
            h('td', {}, actionBtn),
          ));
        });
        body.appendChild(h('div', { className: 'card' },
          h('h3', {}, '通道列表', h('span', { className: 'count' }, String(channels.length))),
          tbl,
        ));
      } catch (e) {
        body.innerHTML = '';
        body.appendChild(h('div', { className: 'card' }, h('div', { className: 'error-block' }, '加载失败: ' + e.message)));
      }
    };

    load();
    return h('div', { className: 'view' },
      ...viewHeader('通道管理', '实时查看并控制各消息平台连接'),
      h('div', { style: { display: 'flex', gap: '8px', marginBottom: '12px' } },
        h('button', { className: 'btn sm', onClick: load }, '刷新'),
      ),
      wrap,
    );
  }

  // ── Pairing (with pending approval) ──
  function renderPairing() {
    const wrap = h('div');
    const platInput = h('input', { placeholder: '平台（telegram / discord…）' });
    const uidInput = h('input', { placeholder: '用户 ID' });
    const nameInput = h('input', { placeholder: '显示名' });
    const resultDiv = h('div', { style: { marginTop: '8px' } });

    const pendingBody = h('div');
    const loadPending = async () => {
      pendingBody.innerHTML = '';
      pendingBody.appendChild(h('div', { className: 'skeleton', style: { height: '80px' } }));
      try {
        const r = await api('/api/pairing/pending');
        pendingBody.innerHTML = '';
        const list = r.requests || r || [];
        if (!Array.isArray(list) || !list.length) {
          pendingBody.appendChild(h('div', { className: 'empty', style: { padding: '20px' } }, '暂无待审批请求'));
          return;
        }
        const tbl = h('table');
        tbl.appendChild(h('tr', {}, h('th', {}, 'Code'), h('th', {}, '平台'), h('th', {}, '用户'), h('th', {}, '显示名'), h('th', {}, '操作')));
        list.forEach(req => {
          tbl.appendChild(h('tr', {},
            h('td', {}, h('code', { style: { fontSize: '12px' } }, req.code || req.id)),
            h('td', {}, req.platform || '—'),
            h('td', {}, req.platformUserId || '—'),
            h('td', {}, req.displayName || '—'),
            h('td', {},
              h('button', { className: 'btn sm primary', onClick: async () => {
                await api('/api/pairing/approve/' + encodeURIComponent(req.id), { method: 'POST' });
                loadPending();
              }}, '批准'),
              h('button', { className: 'btn sm danger', style: { marginLeft: '4px' }, onClick: async () => {
                await api('/api/pairing/reject/' + encodeURIComponent(req.id), { method: 'POST' });
                loadPending();
              }}, '拒绝'),
            ),
          ));
        });
        pendingBody.appendChild(tbl);
      } catch (e) {
        pendingBody.innerHTML = '';
        pendingBody.appendChild(h('div', { className: 'error-block' }, '加载失败: ' + e.message));
      }
    };

    loadPending();

    return h('div', { className: 'view' },
      ...viewHeader('设备配对', '为外部平台用户生成配对码，或审批待处理请求'),
      h('div', { className: 'card' },
        h('h3', {}, '创建配对请求'),
        h('div', { className: 'row' }, platInput, uidInput, nameInput),
        h('div', { className: 'row' },
          h('button', { className: 'btn primary', onClick: async () => {
            try {
              const r = await api('/api/pairing/request', {
                method: 'POST',
                body: JSON.stringify({ platform: platInput.value, platformUserId: uidInput.value, displayName: nameInput.value }),
              });
              resultDiv.innerHTML = '';
              resultDiv.appendChild(h('div', { className: 'badge green' }, '配对码: ' + r.code));
              loadPending();
            } catch (e) {
              resultDiv.innerHTML = '';
              resultDiv.appendChild(h('div', { className: 'error-block' }, e.message));
            }
          }}, '创建配对请求'),
        ),
        resultDiv,
      ),
      h('div', { className: 'card' },
        h('h3', {}, '待审批请求'),
        h('button', { className: 'btn sm', onClick: loadPending, style: { marginBottom: '8px' } }, '刷新'),
        pendingBody,
      ),
    );
  }

  // ── Permissions ──
  function renderPermissions() {
    const roles = ['admin', 'user', 'guest'];
    const perms = ['chat','tools','canvas','subagent','admin','cron','channel.send','memory.write','skill.create','browser','device','file','shell'];
    const tbl = h('table');
    tbl.appendChild(h('tr', {}, h('th', {}, '权限'), ...roles.map(r => h('th', {}, r))));
    perms.forEach(p => {
      tbl.appendChild(h('tr', {}, h('td', {}, p), ...roles.map(r => {
        const ok = p === 'chat' || r === 'admin' || (r === 'user' && (p === 'tools' || p === 'canvas' || p === 'subagent'));
        return h('td', {}, ok ? h('span', { className: 'badge green' }, '✓') : h('span', { className: 'badge neutral' }, '—'));
      })));
    });
    return h('div', { className: 'view' },
      ...viewHeader('权限矩阵', perms.length + ' 项权限 × ' + roles.length + ' 个角色'),
      h('div', { className: 'card' }, tbl),
    );
  }

  // ── Skills (with detail expand) ──
  function renderSkills() {
    const wrap = h('div');
    wrap.appendChild(h('div', { className: 'skeleton', style: { height: '80px', marginBottom: '12px' } }));

    api('/api/skills').then(r => {
      wrap.innerHTML = '';
      const skills = r.skills || [];
      if (!skills.length) {
        wrap.appendChild(h('div', { className: 'card' },
          h('div', { className: 'empty' },
            h('div', { className: 'icon' }, '⚡'),
            h('div', {}, '暂无技能加载'),
            h('div', { className: 'hint', style: { marginTop: '8px' } }, '将技能放入 skills/ 目录后重启服务即可加载'),
          ),
        ));
        return;
      }
      const grid = h('div', { className: 'skill-grid' });
      skills.forEach(s => {
        const detailDiv = h('div', { style: { display: 'none' } });
        const card = h('div', { className: 'skill-card' },
          h('div', { className: 'head' },
            h('div', { className: 'name' }, s.name),
            s.version ? h('span', { className: 'badge blue' }, 'v' + s.version) : null,
          ),
          h('div', { className: 'desc' }, s.description || '（暂无描述）'),
          h('button', { className: 'btn sm ghost', style: { marginTop: '6px', alignSelf: 'flex-start' }, onClick: async () => {
            if (detailDiv.style.display !== 'none') { detailDiv.style.display = 'none'; return; }
            if (detailDiv.innerHTML) { detailDiv.style.display = 'block'; return; }
            try {
              const d = await api('/api/skills/' + encodeURIComponent(s.name));
              detailDiv.innerHTML = '';
              detailDiv.style.display = 'block';
              const panel = h('div', { className: 'detail-panel' });
              panel.appendChild(h('div', { style: { fontSize: '12px', color: 'var(--text-3)', marginBottom: '6px' } },
                '模型: ' + (d.model || '默认') + '  |  温度: ' + (d.temperature || '默认') + '  |  maxTokens: ' + (d.maxTokens || '默认')
              ));
              if (d.tools && d.tools.length) {
                panel.appendChild(h('div', { style: { fontSize: '12px', color: 'var(--text-3)', marginBottom: '6px' } },
                  '工具: ' + d.tools.join(', ')
                ));
              }
              panel.appendChild(h('div', { style: { fontSize: '12px', fontWeight: '600', marginBottom: '4px' } }, 'System Prompt'));
              panel.appendChild(h('pre', {}, d.systemPrompt || '（空）'));
              detailDiv.appendChild(panel);
            } catch (e) { detailDiv.innerHTML = '<p class="error-block">' + e.message + '</p>'; detailDiv.style.display = 'block'; }
          }}, '查看详情'),
          detailDiv,
        );
        grid.appendChild(card);
      });
      wrap.appendChild(h('div', { className: 'card' },
        h('h3', {}, '可用技能', h('span', { className: 'count' }, String(skills.length))),
        grid,
      ));
    }).catch(e => {
      wrap.innerHTML = '';
      wrap.appendChild(h('div', { className: 'card' }, h('div', { className: 'error-block' }, '加载失败: ' + e.message)));
    });

    return h('div', { className: 'view' },
      ...viewHeader('技能', '查看技能详情，或在聊天中选择技能'),
      wrap,
    );
  }

  // ── Extensions ──
  function renderExtensions() {
    const wrap = h('div');
    wrap.appendChild(h('div', { className: 'skeleton', style: { height: '80px' } }));

    api('/api/extensions').then(r => {
      wrap.innerHTML = '';
      const exts = r.extensions || [];
      if (!exts.length) {
        wrap.appendChild(h('div', { className: 'card' },
          h('div', { className: 'empty' },
            h('div', { className: 'icon' }, '🧩'),
            h('div', {}, '暂未加载任何扩展'),
            h('div', { className: 'hint', style: { marginTop: '8px' } }, '将扩展放入 extensions/ 目录后重启'),
          ),
        ));
        return;
      }
      const grid = h('div', { className: 'skill-grid' });
      exts.forEach(e => {
        grid.appendChild(h('div', { className: 'skill-card' },
          h('div', { className: 'head' },
            h('div', { className: 'name' }, e.name || e.id || '未知'),
            e.version ? h('span', { className: 'badge blue' }, 'v' + e.version) : null,
          ),
          h('div', { className: 'desc' }, e.description || '（暂无描述）'),
        ));
      });
      wrap.appendChild(h('div', { className: 'card' },
        h('h3', {}, '已加载扩展', h('span', { className: 'count' }, String(exts.length))),
        grid,
      ));
    }).catch(e => {
      wrap.innerHTML = '';
      wrap.appendChild(h('div', { className: 'card' }, h('div', { className: 'error-block' }, '加载失败: ' + e.message)));
    });

    return h('div', { className: 'view' },
      ...viewHeader('扩展', '已加载的第三方扩展模块'),
      wrap,
    );
  }

  // ── Tools ──
  function renderTools() {
    const wrap = h('div');
    wrap.appendChild(h('div', { className: 'skeleton', style: { height: '80px', marginBottom: '12px' } }));

    const filterInput = h('input', {
      placeholder: '搜索工具名称...',
      style: { flex: '1' },
      onInput: () => applyFilter(),
    });
    const filterCat = h('select', { onChange: () => applyFilter() });
    filterCat.appendChild(h('option', { value: '__all__' }, '全部分类'));
    let allTools = [];
    let dangerousEnabled = false;
    const applyFilter = () => {
      const q = filterInput.value.trim().toLowerCase();
      const cat = filterCat.value;
      const filtered = allTools.filter(t => {
        if (cat !== '__all__' && t._cat !== cat) return false;
        if (q && !t.name.toLowerCase().includes(q) && !(t.description || '').toLowerCase().includes(q)) return false;
        return true;
      });
      renderToolList(filtered);
    };
    const toolListDiv = h('div');

    const renderToolList = (tools) => {
      toolListDiv.innerHTML = '';
      if (!tools.length) {
        toolListDiv.appendChild(h('div', { className: 'empty' }, h('div', { className: 'icon' }, '🔧'), '没有匹配的工具'));
        return;
      }
      const grid = h('div', { className: 'tool-grid' });
      tools.forEach(t => {
        grid.appendChild(h('div', { className: 'tool-card' },
          h('div', { className: 'tool-name' }, t.name),
          h('div', { className: 'tool-desc' }, t.description || '（暂无描述）'),
        ));
      });
      toolListDiv.appendChild(grid);
    };

    api('/api/tools').then(r => {
      wrap.innerHTML = '';
      allTools = r.tools || [];
      dangerousEnabled = r.dangerousTools === true;

      // Dangerous tools toggle
      const toggleCard = h('div', { className: 'card', style: { marginBottom: '12px' } });
      const toggleRow = h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' } });
      const toggleLeft = h('div', {},
        h('div', { style: { fontWeight: '600', fontSize: '13px' } }, '危险工具（Shell / 文件操作）'),
        h('div', { style: { fontSize: '12px', color: 'var(--text-2)', marginTop: '2px' } },
          dangerousEnabled
            ? '已启用 — exec、file_read、file_write、file_edit、list_dir 工具已暴露给 Agent'
            : '已禁用 — Agent 无法执行 Shell 命令和文件读写操作'),
      );

      // Toggle switch
      const switchTrack = h('div', {
        className: 'toggle-switch' + (dangerousEnabled ? ' on' : ''),
        onClick: async () => {
          const next = !dangerousEnabled;
          if (next && !confirm('确定要启用危险工具吗？' + String.fromCharCode(10) + String.fromCharCode(10) + '启用后 Agent 将可以执行 Shell 命令和读写本地文件。' + String.fromCharCode(10) + '请确保您信任所有访问此服务的用户。')) return;
          try {
            const res = await api('/api/tools/dangerous', {
              method: 'POST',
              body: JSON.stringify({ enabled: next }),
            });
            dangerousEnabled = res.dangerousTools;
            switchTrack.className = 'toggle-switch' + (dangerousEnabled ? ' on' : '');
            toggleLeft.innerHTML = '';
            toggleLeft.appendChild(h('div', { style: { fontWeight: '600', fontSize: '13px' } }, '危险工具（Shell / 文件操作）'));
            toggleLeft.appendChild(h('div', { style: { fontSize: '12px', color: dangerousEnabled ? 'var(--red)' : 'var(--text-2)', marginTop: '2px' } },
              dangerousEnabled
                ? '已启用 — exec、file_read、file_write、file_edit、list_dir 工具已暴露给 Agent'
                : '已禁用 — Agent 无法执行 Shell 命令和文件读写操作'));
            statusBadge.className = 'badge ' + (dangerousEnabled ? 'red' : 'green');
            statusBadge.textContent = dangerousEnabled ? '已启用' : '已禁用';
            // Reload tools list
            api('/api/tools').then(r2 => {
              allTools = r2.tools || [];
              countEl.textContent = String(allTools.length);
              applyFilter();
            });
          } catch (e) { alert('操作失败: ' + e.message); }
        },
      }, h('div', { className: 'toggle-knob' }));
      const statusBadge = h('span', { className: 'badge ' + (dangerousEnabled ? 'red' : 'green') },
        dangerousEnabled ? '已启用' : '已禁用');

      toggleRow.appendChild(toggleLeft);
      toggleRow.appendChild(h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, statusBadge, switchTrack));
      toggleCard.appendChild(toggleRow);
      wrap.appendChild(toggleCard);

      // Tool filter
      const cats = new Set();
      allTools.forEach(t => {
        const parts = t.name.split(/[-_]/);
        t._cat = parts.length > 1 ? parts[0] : '通用';
        cats.add(t._cat);
      });
      cats.forEach(c => filterCat.appendChild(h('option', { value: c }, c)));
      const countEl = h('span', { className: 'count' }, String(allTools.length));
      wrap.appendChild(h('div', { className: 'card' },
        h('h3', {}, '内置工具', countEl),
        h('div', { className: 'row' }, filterInput, filterCat),
      ));
      wrap.appendChild(toolListDiv);
      if (r.mcp && r.mcp.length) {
        wrap.appendChild(h('div', { className: 'card', style: { marginTop: '12px' } },
          h('h3', {}, 'MCP 工具', h('span', { className: 'count' }, String(r.mcp.length))),
          h('div', { className: 'tool-grid' },
            ...r.mcp.map(t => h('div', { className: 'tool-card' },
              h('div', { className: 'tool-name' }, t.name),
              h('div', { className: 'tool-desc' }, t.description || '（暂无描述）'),
            ))
          ),
        ));
      }
      renderToolList(allTools);
    }).catch(e => {
      wrap.innerHTML = '';
      wrap.appendChild(h('div', { className: 'card' }, h('div', { className: 'error-block' }, '加载失败: ' + e.message)));
    });

    return h('div', { className: 'view' },
      ...viewHeader('工具', 'Agent 可调用的所有内置工具和 MCP 工具'),
      wrap,
    );
  }

  // ── Learning (Phase 6) ──
  function renderLearning() {
    const wrap = h('div');

    // State
    let statsData = null;
    let knowledgeData = [];
    let feedbackData = null;
    let experimentsData = [];
    let knowledgeCategory = '__all__';
    let activeSection = 'overview';

    const sections = [
      { id: 'overview', label: '概览' },
      { id: 'knowledge', label: '知识库' },
      { id: 'feedback', label: '反馈' },
      { id: 'experiments', label: 'A/B 实验' },
    ];

    const sectionBtns = h('div', { style: { display: 'flex', gap: '4px', marginBottom: '12px' } });
    sections.forEach(sec => {
      sectionBtns.appendChild(h('button', {
        className: 'btn sm' + (sec.id === activeSection ? ' primary' : ''),
        onClick: () => { activeSection = sec.id; renderContent(); },
      }, sec.label));
    });
    wrap.appendChild(sectionBtns);

    const contentDiv = h('div');

    async function loadAll() {
      const results = await Promise.allSettled([
        api('/api/learning/stats'),
        api('/api/learning/knowledge'),
        api('/api/feedback'),
        api('/api/experiments'),
      ]);
      if (results[0].status === 'fulfilled') statsData = results[0].value;
      if (results[1].status === 'fulfilled') knowledgeData = results[1].value.entries ?? [];
      if (results[2].status === 'fulfilled') feedbackData = results[2].value.stats ?? results[2].value;
      if (results[3].status === 'fulfilled') experimentsData = results[3].value.experiments ?? [];
      renderContent();
    }

    function renderContent() {
      contentDiv.innerHTML = '';
      switch (activeSection) {
        case 'overview': renderOverview(); break;
        case 'knowledge': renderKnowledge(); break;
        case 'feedback': renderFeedback(); break;
        case 'experiments': renderExperiments(); break;
      }
    }

    function renderOverview() {
      if (!statsData) {
        contentDiv.appendChild(h('div', { className: 'card' }, h('div', { className: 'empty' }, '加载中...')));
        return;
      }
      contentDiv.appendChild(h('div', { className: 'stat-grid' },
        h('div', { className: 'stat-card' },
          h('div', { className: 'label' }, '知识条目'),
          h('div', { className: 'value' }, String(statsData.totalKnowledge ?? 0)),
        ),
        h('div', { className: 'stat-card' },
          h('div', { className: 'label' }, '反馈数'),
          h('div', { className: 'value' }, String(statsData.totalFeedback ?? 0)),
        ),
        h('div', { className: 'stat-card' },
          h('div', { className: 'label' }, '平均质量'),
          h('div', { className: 'value' }, ((statsData.avgQuality ?? 0) * 100).toFixed(0) + '%'),
        ),
        h('div', { className: 'stat-card' },
          h('div', { className: 'label' }, '低质量会话'),
          h('div', { className: 'value' }, String(statsData.lowQualityCount ?? 0)),
        ),
      ));

      // Pipeline description
      contentDiv.appendChild(h('div', { className: 'card' },
        h('h3', {}, '学习闭环'),
        h('p', { className: 'hint' }, '反馈收集 → 质量评估 → 知识提取 → Prompt 优化 → 自动注入'),
        h('div', { className: 'row', style: { marginTop: '8px' } },
          h('button', { className: 'btn primary sm', onClick: async () => {
            try {
              const store = await api('/api/sessions?limit=10');
              const ids = (store.sessions || []).map(s => s.id);
              if (ids.length === 0) { alert('没有可分析的会话'); return; }
              const report = await api('/api/learning/cycle', {
                method: 'POST',
                body: JSON.stringify({ sessionIds: ids }),
              });
              alert('学习周期完成\\n分析: ' + report.sessionsAnalyzed + ' 会话\\n提取: ' + report.knowledgeExtracted + ' 条知识\\n低质量: ' + report.lowQualityCount);
              loadAll();
            } catch (e) { alert('触发失败: ' + e.message); }
          }}, '手动触发学习周期'),
        ),
      ));
    }

    function renderKnowledge() {
      // Category filter
      const filterRow = h('div', { className: 'row' });
      const catSel = h('select', { onChange: () => {
        knowledgeCategory = catSel.value;
        renderKnowledge();
      }});
      ['__all__', 'tool-pattern', 'failure-pattern', 'user-preference', 'workflow', 'correction'].forEach(c => {
        catSel.appendChild(h('option', { value: c, selected: c === knowledgeCategory },
          c === '__all__' ? '全部分类' : c));
      });
      filterRow.appendChild(catSel);
      filterRow.appendChild(h('button', { className: 'btn sm', onClick: () => {
        api('/api/learning/knowledge' + (knowledgeCategory !== '__all__' ? '?category=' + knowledgeCategory : ''))
          .then(r => { knowledgeData = r.entries ?? []; renderKnowledge(); }).catch(() => {});
      }}, '刷新'));
      contentDiv.appendChild(filterRow);

      const filtered = knowledgeCategory === '__all__'
        ? knowledgeData
        : knowledgeData.filter(k => k.category === knowledgeCategory);

      if (!filtered.length) {
        contentDiv.appendChild(h('div', { className: 'card' },
          h('div', { className: 'empty' }, h('div', { className: 'icon' }, '📚'), '暂无知识条目'),
        ));
        return;
      }

      const tbl = h('table');
      tbl.appendChild(h('tr', {},
        h('th', {}, '分类'), h('th', {}, '内容'), h('th', {}, '置信度'),
        h('th', {}, '出现次数'), h('th', {}, '操作'),
      ));
      filtered.forEach(k => {
        const catBadge = h('span', { className: 'badge ' + (
          k.category === 'tool-pattern' ? 'blue' :
          k.category === 'failure-pattern' ? 'red' :
          k.category === 'user-preference' ? 'green' :
          k.category === 'workflow' ? 'yellow' : 'neutral'
        ) }, k.category);
        tbl.appendChild(h('tr', {},
          h('td', {}, catBadge),
          h('td', { style: { maxWidth: '360px', fontSize: '12px', lineHeight: '1.4' } }, k.content.slice(0, 200)),
          h('td', {}, (k.confidence * 100).toFixed(0) + '%'),
          h('td', {}, String(k.occurrenceCount)),
          h('td', {},
            h('button', { className: 'btn sm danger', onClick: async () => {
              await api('/api/learning/knowledge/' + encodeURIComponent(k.id), { method: 'DELETE' });
              loadAll();
            }}, '删除'),
          ),
        ));
      });
      contentDiv.appendChild(h('div', { className: 'card' },
        h('h3', {}, '知识库', h('span', { className: 'count' }, String(filtered.length))),
        tbl,
      ));
    }

    function renderFeedback() {
      if (!feedbackData) {
        contentDiv.appendChild(h('div', { className: 'card' }, h('div', { className: 'empty' }, '加载中...')));
        return;
      }
      const s = feedbackData.stats ?? feedbackData;
      contentDiv.appendChild(h('div', { className: 'stat-grid' },
        h('div', { className: 'stat-card' },
          h('div', { className: 'label' }, '总反馈'),
          h('div', { className: 'value' }, String(s.total ?? 0)),
        ),
        h('div', { className: 'stat-card' },
          h('div', { className: 'label' }, '正面'),
          h('div', { className: 'value', style: { color: 'var(--green)' } }, String(s.positive ?? 0)),
        ),
        h('div', { className: 'stat-card' },
          h('div', { className: 'label' }, '负面'),
          h('div', { className: 'value', style: { color: 'var(--red)' } }, String(s.negative ?? 0)),
        ),
        h('div', { className: 'stat-card' },
          h('div', { className: 'label' }, '平均评分'),
          h('div', { className: 'value' }, (s.avgRating ?? 0).toFixed(1)),
        ),
      ));

      // Submit feedback form
      const fbSessionId = h('input', { placeholder: '会话 ID' });
      const fbSignal = h('select');
      fbSignal.appendChild(h('option', { value: 'positive' }, '👍 正面'));
      fbSignal.appendChild(h('option', { value: 'negative' }, '👎 负面'));
      fbSignal.appendChild(h('option', { value: 'neutral' }, '😐 中性'));
      const fbRating = h('input', { type: 'number', placeholder: '评分 1-5', min: '1', max: '5', style: { width: '80px' } });
      const fbComment = h('input', { placeholder: '评论（可选）' });
      const fbResult = h('div', { style: { marginTop: '6px' } });

      contentDiv.appendChild(h('div', { className: 'card' },
        h('h3', {}, '提交反馈'),
        h('div', { className: 'row' }, fbSessionId, fbSignal, fbRating, fbComment),
        h('div', { className: 'row' },
          h('button', { className: 'btn primary sm', onClick: async () => {
            const sid = fbSessionId.value.trim();
            if (!sid) { alert('请输入会话 ID'); return; }
            try {
              await api('/api/feedback', {
                method: 'POST',
                body: JSON.stringify({
                  sessionId: sid,
                  signal: fbSignal.value,
                  rating: fbRating.value ? Number(fbRating.value) : undefined,
                  comment: fbComment.value || undefined,
                }),
              });
              fbResult.innerHTML = '';
              fbResult.appendChild(h('span', { className: 'badge green' }, '提交成功'));
              loadAll();
            } catch (e) {
              fbResult.innerHTML = '';
              fbResult.appendChild(h('span', { className: 'badge red' }, '失败: ' + e.message));
            }
          }}, '提交'),
        ),
        fbResult,
      ));
    }

    function renderExperiments() {
      // Create experiment form
      const expName = h('input', { placeholder: '实验名称' });
      const expSkill = h('input', { placeholder: '技能名称' });
      const expPromptA = h('textarea', { placeholder: '变体 A 的 Prompt...', style: { minHeight: '60px' } });
      const expPromptB = h('textarea', { placeholder: '变体 B 的 Prompt...', style: { minHeight: '60px' } });
      const expResult = h('div', { style: { marginTop: '6px' } });

      contentDiv.appendChild(h('div', { className: 'card' },
        h('h3', {}, '创建 A/B 实验'),
        h('div', { className: 'row' }, expName, expSkill),
        h('div', { style: { fontSize: '12px', color: 'var(--text-3)', marginBottom: '4px' } }, '变体 A Prompt:'),
        expPromptA,
        h('div', { style: { fontSize: '12px', color: 'var(--text-3)', marginBottom: '4px', marginTop: '6px' } }, '变体 B Prompt:'),
        expPromptB,
        h('div', { className: 'row', style: { marginTop: '8px' } },
          h('button', { className: 'btn primary sm', onClick: async () => {
            const name = expName.value.trim();
            const skill = expSkill.value.trim();
            if (!name || !skill || !expPromptA.value || !expPromptB.value) {
              alert('请填写所有字段'); return;
            }
            try {
              await api('/api/experiments', {
                method: 'POST',
                body: JSON.stringify({
                  name, skillName: skill, status: 'draft',
                  variants: [
                    { id: 'a', label: 'A', skillVersion: '1', prompt: expPromptA.value },
                    { id: 'b', label: 'B', skillVersion: '2', prompt: expPromptB.value },
                  ],
                  trafficSplit: [50, 50],
                }),
              });
              expResult.innerHTML = '';
              expResult.appendChild(h('span', { className: 'badge green' }, '创建成功'));
              loadAll();
            } catch (e) {
              expResult.innerHTML = '';
              expResult.appendChild(h('span', { className: 'badge red' }, '失败: ' + e.message));
            }
          }}, '创建实验'),
        ),
        expResult,
      ));

      // List experiments
      if (!experimentsData.length) {
        contentDiv.appendChild(h('div', { className: 'card' },
          h('div', { className: 'empty' }, h('div', { className: 'icon' }, '🧪'), '暂无 A/B 实验'),
        ));
        return;
      }

      const tbl = h('table');
      tbl.appendChild(h('tr', {},
        h('th', {}, '名称'), h('th', {}, '技能'), h('th', {}, '状态'),
        h('th', {}, '创建时间'), h('th', {}, '操作'),
      ));
      experimentsData.forEach(exp => {
        const statusBadge = h('span', { className: 'badge ' + (
          exp.status === 'running' ? 'green' :
          exp.status === 'completed' ? 'blue' :
          exp.status === 'paused' ? 'yellow' : 'neutral'
        ) }, exp.status);
        const actionBtns = exp.status === 'draft' || exp.status === 'paused'
          ? h('button', { className: 'btn sm primary', onClick: async () => {
              await api('/api/experiments/' + encodeURIComponent(exp.id) + '/start', { method: 'POST' });
              loadAll();
            }}, '启动')
          : exp.status === 'running'
            ? h('button', { className: 'btn sm', onClick: async () => {
                await api('/api/experiments/' + encodeURIComponent(exp.id) + '/pause', { method: 'POST' });
                loadAll();
              }}, '暂停')
            : h('span', { className: 'badge blue' }, '已完成');
        tbl.appendChild(h('tr', {},
          h('td', { style: { fontWeight: '500' } }, exp.name),
          h('td', {}, h('code', { style: { fontSize: '12px' } }, exp.skillName)),
          h('td', {}, statusBadge),
          h('td', { style: { fontSize: '12px', color: 'var(--text-2)' } }, fmtRelTime(exp.createdAt / 1000)),
          h('td', {}, actionBtns),
        ));
      });
      contentDiv.appendChild(h('div', { className: 'card' },
        h('h3', {}, '实验列表', h('span', { className: 'count' }, String(experimentsData.length))),
        tbl,
      ));
    }

    loadAll();

    return h('div', { className: 'view' },
      ...viewHeader('自学习', '反馈收集 → 质量评估 → 知识提取 → Prompt 优化 → 自动注入'),
      wrap,
      contentDiv,
    );
  }

${PANEL_AGENT_DEBUG_VIEW}

${PANEL_APPROVALS_VIEW}

${PANEL_CAPABILITIES_VIEW}

${PANEL_INSIGHTS_VIEW}

${PANEL_SYSTEM_VIEW}

${PANEL_WORKERS_VIEW}

  // ── Init ──
  render();
  fetch(C.apiBase + '/health')
    .then(r => r.json())
    .then(() => { healthOk = true; render(); })
    .catch(() => { healthOk = false; render(); });
})();
`;
