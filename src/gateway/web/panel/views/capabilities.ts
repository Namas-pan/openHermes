export const PANEL_CAPABILITIES_VIEW = `
  // ── Capability Debug ──
  function renderCapabilities() {
    const wrap = h('div');
    let surface = 'panel';
    let role = 'admin';
    let session = '';

    function renderListCard(title, items, kind) {
      return h('div', { className: 'card' },
        h('h3', {}, title, h('span', { className: 'count' }, String(items.length))),
        items.length
          ? h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
              ...items.map(item => h('span', { className: 'badge ' + kind }, item)))
          : h('div', { className: 'empty', style: { padding: '16px' } }, '无'),
      );
    }

    async function load() {
      wrap.innerHTML = '';
      wrap.appendChild(h('div', { className: 'skeleton', style: { height: '180px', marginBottom: '12px' } }));

      try {
        const params = new URLSearchParams({ surface, role });
        if (session.trim()) params.set('sessionId', session.trim());
        const r = await api('/api/capabilities/debug?' + params.toString());

        wrap.innerHTML = '';
        wrap.appendChild(h('div', { className: 'stat-grid' },
          h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '已注册'),
            h('div', { className: 'value' }, String(r.totals?.registered || 0)),
          ),
          h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '可见工具'),
            h('div', { className: 'value' }, String(r.totals?.visible || 0)),
          ),
          h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, 'Tier 过滤'),
            h('div', { className: 'value' }, String(r.totals?.excludedByTier || 0)),
          ),
          h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, 'Surface / 权限过滤'),
            h('div', { className: 'value small' },
              String((r.totals?.excludedBySurface || 0) + (r.totals?.excludedByPermission || 0))),
          ),
        ));

        wrap.appendChild(h('div', { className: 'card' },
          h('h3', {}, '当前上下文'),
          h('div', { className: 'row', style: { gap: '16px', flexWrap: 'wrap' } },
            h('div', {}, 'surface: ' + (r.context?.surface || '-')),
            h('div', {}, 'role: ' + (r.context?.role || '-')),
            h('div', {}, 'trusted: ' + (r.context?.isTrusted ? 'yes' : 'no')),
            h('div', {}, 'session: ' + (r.context?.sessionId || '—')),
          ),
        ));

        wrap.appendChild(renderListCard('可见工具', r.visibleToolNames || [], 'green'));
        wrap.appendChild(renderListCard('Tier 过滤', r.excludedByTier || [], 'yellow'));
        wrap.appendChild(renderListCard('Surface 过滤', r.excludedBySurface || [], 'blue'));
        wrap.appendChild(renderListCard('权限过滤', r.excludedByPermission || [], 'red'));
      } catch (e) {
        wrap.innerHTML = '';
        wrap.appendChild(h('div', { className: 'card' },
          h('div', { className: 'error-block' }, '加载 capability 调试数据失败: ' + e.message),
        ));
      }
    }

    const surfaceSel = h('select', {
      onChange: () => {
        surface = surfaceSel.value;
        load();
      },
    },
      h('option', { value: 'panel' }, 'panel'),
      h('option', { value: 'cli' }, 'cli'),
      h('option', { value: 'channel' }, 'channel'),
      h('option', { value: 'webhook' }, 'webhook'),
      h('option', { value: 'internal' }, 'internal'),
    );
    surfaceSel.value = surface;

    const roleSel = h('select', {
      onChange: () => {
        role = roleSel.value;
        load();
      },
    },
      h('option', { value: 'admin' }, 'admin'),
      h('option', { value: 'user' }, 'user'),
      h('option', { value: 'guest' }, 'guest'),
    );
    roleSel.value = role;

    const sessionInput = h('input', {
      value: session,
      placeholder: '可选 sessionId',
      onChange: () => {
        session = sessionInput.value;
      },
    });

    load();
    return h('div', { className: 'view' },
      ...viewHeader('能力调试', '查看当前请求上下文下哪些工具可见，以及它们被哪一层策略过滤'),
      h('div', { className: 'card' },
        h('div', { className: 'row', style: { flexWrap: 'wrap' } },
          surfaceSel,
          roleSel,
          sessionInput,
          h('button', { className: 'btn sm', onClick: load }, '刷新'),
        ),
      ),
      wrap,
    );
  }
`;
