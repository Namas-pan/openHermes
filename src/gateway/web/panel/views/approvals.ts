export const PANEL_APPROVALS_VIEW = `
  // ── Approval Center ──
  function renderApprovals() {
    const wrap = h('div');

    async function approve(id, scope) {
      await api('/api/approvals/' + encodeURIComponent(id) + '/approve', {
        method: 'POST',
        body: JSON.stringify({ scope }),
      });
      await load();
    }

    async function reject(id) {
      await api('/api/approvals/' + encodeURIComponent(id) + '/reject', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await load();
    }

    async function load() {
      wrap.innerHTML = '';
      wrap.appendChild(h('div', { className: 'skeleton', style: { height: '180px', marginBottom: '12px' } }));

      try {
        const r = await api('/api/approvals?status=pending');
        wrap.innerHTML = '';

        wrap.appendChild(h('div', { className: 'stat-grid' },
          h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '待审批'),
            h('div', { className: 'value' }, String(r.pendingCount || 0)),
          ),
          h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '当前列表'),
            h('div', { className: 'value' }, String(r.count || 0)),
          ),
        ));

        if (!r.approvals || !r.approvals.length) {
          wrap.appendChild(h('div', { className: 'card' },
            h('div', { className: 'empty' },
              h('div', { className: 'icon' }, '✅'),
              '暂无待审批请求',
            ),
          ));
          return;
        }

        r.approvals.forEach(item => {
          let prettyArgs = item.toolArgs || '{}';
          try {
            prettyArgs = JSON.stringify(JSON.parse(item.toolArgs || '{}'), null, 2);
          } catch {}

          wrap.appendChild(h('div', { className: 'card' },
            h('h3', {}, item.toolName, h('span', { className: 'count' }, item.status || 'pending')),
            h('div', { className: 'row', style: { gap: '16px', flexWrap: 'wrap', marginBottom: '10px' } },
              h('div', {}, '请求 ID: ' + item.id),
              h('div', {}, '会话: ' + (item.sessionId || '—')),
              h('div', {}, '来源: ' + (item.surface || '—')),
            ),
            item.reason ? h('p', { className: 'hint', style: { marginBottom: '10px' } }, item.reason) : null,
            h('div', { className: 'detail-panel' },
              h('pre', {}, prettyArgs),
            ),
            h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '12px' } },
              h('button', { className: 'btn sm primary', onClick: () => approve(item.id, 'once') }, '批准一次'),
              h('button', { className: 'btn sm', onClick: () => approve(item.id, 'session') }, '批准本会话'),
              h('button', { className: 'btn sm', onClick: () => approve(item.id, 'always') }, '始终批准'),
              h('button', { className: 'btn sm danger', onClick: () => reject(item.id) }, '拒绝'),
            ),
          ));
        });
      } catch (e) {
        wrap.innerHTML = '';
        wrap.appendChild(h('div', { className: 'card' },
          h('div', { className: 'error-block' }, '加载审批队列失败: ' + e.message),
        ));
      }
    }

    load();
    return h('div', { className: 'view' },
      ...viewHeader('审批中心', 'shell、file、process、patch 等高风险操作会先进入待审批队列'),
      h('div', { style: { display: 'flex', gap: '8px', marginBottom: '12px' } },
        h('button', { className: 'btn sm', onClick: load }, '刷新'),
      ),
      wrap,
    );
  }
`;
