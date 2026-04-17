export const PANEL_WORKERS_VIEW = `
  // ── Workers ──
  function renderWorkers() {
    const wrap = h('div');
    wrap.appendChild(h('div', { className: 'skeleton', style: { height: '120px' } }));
    api('/api/workers').then(r => {
      wrap.innerHTML = '';
      if (!r.workers || !r.workers.length) {
        wrap.appendChild(h('div', { className: 'card' },
          h('div', { className: 'empty' }, h('div', { className: 'icon' }, '⚙️'), '暂无活跃 Worker'),
        ));
        return;
      }
      const tbl = h('table');
      tbl.appendChild(h('tr', {}, h('th', {}, 'ID'), h('th', {}, '状态')));
      r.workers.forEach(w => tbl.appendChild(h('tr', {},
        h('td', {}, w.id),
        h('td', {}, h('span', { className: 'badge ' + (w.status === 'running' ? 'green' : 'yellow') }, w.status)),
      )));
      wrap.appendChild(h('div', { className: 'card' },
        h('h3', {}, 'Worker 子 Agent', h('span', { className: 'count' }, String(r.workers.length))),
        tbl,
      ));
    }).catch(e => {
      wrap.innerHTML = '';
      wrap.appendChild(h('div', { className: 'card' }, h('div', { className: 'error-block' }, '加载失败: ' + e.message)));
    });
    return h('div', { className: 'view' },
      ...viewHeader('Workers', '子 Agent 运行状态'),
      wrap,
    );
  }
`;
