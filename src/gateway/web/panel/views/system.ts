export const PANEL_SYSTEM_VIEW = `
  // ── System Status ──
  function renderSystem() {
    const wrap = h('div');
    wrap.appendChild(h('div', { className: 'skeleton', style: { height: '160px', marginBottom: '12px' } }));

    const load = async () => {
      wrap.innerHTML = '';
      wrap.appendChild(h('div', { className: 'skeleton', style: { height: '160px', marginBottom: '12px' } }));
      try {
        const r = await api('/health');
        wrap.innerHTML = '';
        const services = r.services || {};
        const svcNames = Object.keys(services);
        const activeCount = svcNames.filter(k => services[k]).length;

        wrap.appendChild(h('div', { className: 'stat-grid' },
          h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '版本'),
            h('div', { className: 'value small' }, 'v' + (r.version || C.version)),
          ),
          h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '服务状态'),
            h('div', { className: 'value' }, activeCount + '/' + svcNames.length),
          ),
          h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '运行状态'),
            h('div', { className: 'value small' }, r.status === 'ok' ? '正常运行' : r.status || '未知'),
          ),
        ));

        const svcDiv = h('div', { className: 'service-list' });
        svcNames.forEach(name => {
          const ok = services[name];
          svcDiv.appendChild(h('span', { className: 'service-tag' + (ok ? '' : ' inactive') },
            h('span', { className: 'sv-dot' }),
            name,
          ));
        });
        wrap.appendChild(h('div', { className: 'card' },
          h('h3', {}, '服务组件', h('span', { className: 'count' }, String(svcNames.length))),
          svcDiv,
        ));

        const statsDiv = h('div', { className: 'stat-grid' });
        wrap.appendChild(h('div', { className: 'card' },
          h('h3', {}, '快速统计'),
          statsDiv,
        ));

        try {
          const s = await api('/api/sessions?limit=1');
          statsDiv.appendChild(h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '总会话数'),
            h('div', { className: 'value' }, String(s.total ?? (s.sessions || []).length)),
          ));
        } catch { /* ignore */ }

        try {
          const t = await api('/api/tools');
          statsDiv.appendChild(h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '工具数'),
            h('div', { className: 'value' }, String(t.count || (t.tools || []).length)),
          ));
        } catch { /* ignore */ }

        try {
          const sk = await api('/api/skills');
          statsDiv.appendChild(h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '技能数'),
            h('div', { className: 'value' }, String((sk.skills || []).length)),
          ));
        } catch { /* ignore */ }

        try {
          const p = await api('/api/plugins');
          statsDiv.appendChild(h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '插件数'),
            h('div', { className: 'value' }, String((p.plugins || []).length)),
          ));
        } catch { /* ignore */ }

        try {
          const ch = await api('/api/channels');
          const channels = ch.channels || [];
          const onlineCount = channels.filter(c => c.connected).length;
          statsDiv.appendChild(h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '通道'),
            h('div', { className: 'value' }, onlineCount + '/' + channels.length),
          ));
        } catch { /* ignore */ }

        try {
          const w = await api('/api/workers');
          statsDiv.appendChild(h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, 'Workers'),
            h('div', { className: 'value' }, String(w.count || (w.workers || []).length)),
          ));
        } catch { /* ignore */ }

        try {
          const ctb = await api('/api/contributions');
          const summary = ctb.summary || { total: 0, runtime: 0, asset: 0, byKind: {} };
          const items = ctb.contributions || [];
          const list = h('div', { className: 'skill-grid' });
          items.forEach(item => {
            const meta = [];
            if (item.manifest && item.manifest.runtime) meta.push(item.manifest.runtime);
            if (item.status) meta.push(item.status);
            if (item.migration && item.migration.preferredPath) meta.push('→ ' + item.migration.preferredPath);
            list.appendChild(h('div', { className: 'skill-card' },
              h('div', { className: 'head' },
                h('div', { className: 'name' }, (item.manifest && item.manifest.name) || item.id || 'unknown'),
                h('span', { className: 'badge blue' }, (item.manifest && item.manifest.kind) || 'unknown'),
              ),
              h('div', { className: 'desc' }, (item.manifest && item.manifest.description) || 'No description'),
              h('div', { style: { fontSize: '12px', color: 'var(--text-3)', marginTop: '8px' } }, meta.join(' · ')),
            ));
          });
          wrap.appendChild(h('div', { className: 'card' },
            h('h3', {}, 'Capability Contributions', h('span', { className: 'count' }, String(summary.total || items.length))),
            h('div', { className: 'stat-grid', style: { marginBottom: '12px' } },
              h('div', { className: 'stat-card' },
                h('div', { className: 'label' }, 'Runtime'),
                h('div', { className: 'value' }, String(summary.runtime || 0)),
              ),
              h('div', { className: 'stat-card' },
                h('div', { className: 'label' }, 'Asset'),
                h('div', { className: 'value' }, String(summary.asset || 0)),
              ),
              h('div', { className: 'stat-card' },
                h('div', { className: 'label' }, 'Legacy Ext'),
                h('div', { className: 'value' }, String((summary.byKind && summary.byKind.extension) || 0)),
              ),
            ),
            items.length ? list : h('div', { className: 'empty' }, 'No contributions loaded'),
          ));
        } catch { /* ignore */ }
      } catch (e) {
        wrap.innerHTML = '';
        wrap.appendChild(h('div', { className: 'card' },
          h('div', { className: 'error-block' }, '无法获取系统状态: ' + e.message),
        ));
      }
    };

    load();
    return h('div', { className: 'view' },
      ...viewHeader('系统状态', '运行状态、服务组件和实时统计'),
      h('div', { style: { display: 'flex', gap: '8px', marginBottom: '12px' } },
        h('button', { className: 'btn sm', onClick: load }, '刷新'),
      ),
      wrap,
    );
  }
`;
