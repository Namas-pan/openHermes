export const PANEL_INSIGHTS_VIEW = `
  // ── Insights ──
  function renderInsights() {
    const wrap = h('div');

    function renderTableCard(title, headers, rows, emptyText) {
      if (!rows.length) {
        return h('div', { className: 'card' },
          h('h3', {}, title),
          h('div', { className: 'empty' }, emptyText),
        );
      }
      const tbl = h('table');
      tbl.appendChild(h('tr', {}, ...headers.map(text => h('th', {}, text))));
      rows.forEach(row => tbl.appendChild(h('tr', {}, ...row.map(cell => h('td', {}, cell)))));
      return h('div', { className: 'card' }, h('h3', {}, title), tbl);
    }

    async function load() {
      wrap.innerHTML = '';
      wrap.appendChild(h('div', { className: 'skeleton', style: { height: '180px', marginBottom: '12px' } }));
      try {
        const r = await api('/api/insights');
        const overview = r.overview || {};
        const activity = r.activityPatterns || {};

        wrap.innerHTML = '';
        wrap.appendChild(h('div', { className: 'stat-grid' },
          h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '会话'),
            h('div', { className: 'value' }, String(overview.totalSessions || 0)),
          ),
          h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '消息'),
            h('div', { className: 'value' }, String(overview.totalMessages || 0)),
          ),
          h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '工具调用'),
            h('div', { className: 'value' }, String(overview.totalToolCalls || 0)),
          ),
          h('div', { className: 'stat-card' },
            h('div', { className: 'label' }, '估费'),
            h('div', { className: 'value small' }, '$' + Number(overview.estimatedCostUsd || 0).toFixed(2)),
          ),
        ));

        wrap.appendChild(h('div', { className: 'card' },
          h('h3', {}, '概览'),
          h('div', { className: 'hint' },
            '生成时间：' + new Date(r.generatedAt || Date.now()).toLocaleString('zh-CN') +
            ' · 会话样本：' + String(r.source?.sessions || 0) +
            ' · 消息样本：' + String(r.source?.messages || 0),
          ),
          h('div', { className: 'row', style: { marginTop: '8px', gap: '16px', flexWrap: 'wrap' } },
            h('div', {}, '活跃时长：' + Math.round((overview.activeDurationMs || 0) / 60000) + ' min'),
            h('div', {}, '平均会话：' + Math.round((overview.avgSessionDurationMs || 0) / 1000) + ' s'),
            h('div', {}, 'Input：' + String(overview.inputTokens || 0)),
            h('div', {}, 'Output：' + String(overview.outputTokens || 0)),
          ),
        ));

        wrap.appendChild(h('div', { className: 'card' },
          h('h3', {}, '活跃模式'),
          h('div', { className: 'row', style: { gap: '16px', flexWrap: 'wrap' } },
            h('div', {}, '最忙日：' + (activity.busiestDay || '-')),
            h('div', {}, '最忙时：' + String(activity.busiestHour ?? '-')),
            h('div', {}, '活跃天数：' + String(activity.activeDays || 0)),
            h('div', {}, '最长连续：' + String(activity.longestStreak || 0)),
          ),
        ));

        wrap.appendChild(renderTableCard(
          '模型分布',
          ['Model', 'Sessions', 'Tokens', 'Cost'],
          (r.modelBreakdown || []).slice(0, 8).map(item => [
            item.model || 'unknown',
            String(item.sessions || 0),
            String(item.totalTokens || 0),
            '$' + Number(item.estimatedCostUsd || 0).toFixed(2),
          ]),
          '暂无模型数据',
        ));

        wrap.appendChild(renderTableCard(
          '平台分布',
          ['Source', 'Sessions', 'Messages', 'Tools'],
          (r.platformBreakdown || []).slice(0, 8).map(item => [
            item.source || 'unknown',
            String(item.sessions || 0),
            String(item.messages || 0),
            String(item.toolCalls || 0),
          ]),
          '暂无平台数据',
        ));

        wrap.appendChild(renderTableCard(
          '工具分布',
          ['Tool', 'Calls', 'Share'],
          (r.toolBreakdown || []).slice(0, 10).map(item => [
            item.toolName || 'unknown',
            String(item.callCount || 0),
            Number(item.percentage || 0).toFixed(1) + '%',
          ]),
          '暂无工具数据',
        ));

        wrap.appendChild(renderTableCard(
          'Notable Sessions',
          ['Session', 'Metric', 'Value'],
          (r.notableSessions || []).slice(0, 6).map(item => [
            item.title || item.sessionId || '-',
            item.metric || '-',
            String(item.value || 0),
          ]),
          '暂无显著会话',
        ));
      } catch (e) {
        wrap.innerHTML = '';
        wrap.appendChild(h('div', { className: 'card' },
          h('div', { className: 'error-block' }, '加载洞察失败: ' + e.message),
        ));
      }
    }

    load();
    return h('div', { className: 'view' },
      ...viewHeader('洞察', '从会话、消息、工具和模型使用情况生成运营分析'),
      h('div', { style: { display: 'flex', gap: '8px', marginBottom: '12px' } },
        h('button', { className: 'btn sm', onClick: load }, '刷新'),
      ),
      wrap,
    );
  }
`;
